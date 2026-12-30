/**
 * Projects the already-ingested `releases` into the `open_calls` collection.
 *
 * Spike-confirmed: llamado-* / aclar_llamado-* / ajuste_llamado-* are already in
 * `releases` with the full tender object inline, so this reads Mongo — no RSS or
 * record round-trip in the common path. All releases for one contracting process
 * share an `ocid`, which is how a call's full lifecycle is gathered.
 */
import { ReleaseModel } from "../../../shared/models/release";
import { OpenCallModel } from "../../../shared/models/open_call";
import { FINAL_STATUSES } from "../../../shared/alerts/call-change";
import { SavedCallModel } from "../../../shared/models/saved_call";
import { SiceCatalogModel } from "../../../shared/models/sice_catalog";
import type { OpenCallStatus } from "../../../shared/types/monitor";
import { enrichProjectionWithCatalog, projectOpenCall } from "./project";
import type { CatalogLookupEntry, OpenCallProjection, ReleaseLike } from "./project";
import { isAlertBacklog } from "./backlog";
import { attachProbedPliegos } from "./pliego-probe";
import type { ProbeBudget } from "./pliego-probe";
import { pliegoDocsSignature } from "../../../shared/pliego/docs-signature";
import { sourceClock } from "../../../shared/utils/deadline";

const TENDER_ID_REGEX = /^(llamado|aclar_llamado|ajuste_llamado)-/;
const LLAMADO_ID_REGEX = /^llamado-/;
const ALERTABLE: OpenCallStatus[] = ["open", "clarification", "amended"];

const DAY_MS = 86_400_000;

// Per-run cap on pliego HEAD-probes against the government site. Steady state is
// ~0 (each call is probed once, ever); this only bounds the first run over a
// backlog. Backfill of the historical backlog is the deliberate, dedicated job
// (src/jobs/backfill-pliego-docs.ts).
const PROBE_MAX_PER_SYNC = Number(process.env.PLIEGO_PROBE_MAX_PER_SYNC ?? 150);

export interface SyncOptions {
  /** Look-back window (days) for recently updated tender releases. Default 2. */
  sinceDays?: number;
  /** Backfill mode: seed firstSeenAt but never report calls as "new" (no alerts). */
  suppressAlerts?: boolean;
  now?: Date;
  log?: (msg: string) => void;
}

export interface SyncResult {
  candidateOcids: number;
  processed: number;
  upserted: number;
  inserted: number;
  newlyOpenedCompraIds: string[];
}

const RELEASE_FIELDS = "id ocid date tag buyer tender awards parties";
const OCID_BATCH = 500;

/**
 * Enrich a batch of freshly-projected calls with SICE catalog data in place. One
 * `sice_catalog` query for the codes in this batch; missing codes fall through.
 * Pre-enrichment `classificationSet` holds only bare article codes.
 */
async function enrichBatch(projections: OpenCallProjection[]): Promise<void> {
  const codes = new Set<string>();
  for (const p of projections) for (const c of p.classificationSet) codes.add(c);
  if (!codes.size) return;
  const docs = (await SiceCatalogModel.find({ code: { $in: [...codes] } })
    .select("code rubroTokens canonicalName synonyms unitName")
    .lean()) as Array<{ code: string } & CatalogLookupEntry>;
  const lookup = new Map<string, CatalogLookupEntry>(docs.map((d) => [d.code, d]));
  for (const p of projections) enrichProjectionWithCatalog(p, (code) => lookup.get(code));
}

/**
 * Los llamados guardados que todavía no terminaron. La adjudicación llega cuando el plazo ya pasó y
 * los otros dos criterios no miran más ese llamado: sin esto, quien lo sigue nunca se entera.
 */
async function savedOcids(): Promise<string[]> {
  const compraIds = await SavedCallModel.distinct("compraId", { "seen.status": { $nin: FINAL_STATUSES } });
  const ocids = await OpenCallModel.distinct("ocid", { compraId: { $in: compraIds }, status: { $nin: FINAL_STATUSES } });
  return ocids.filter(Boolean);
}

export async function syncOpenCalls(options: SyncOptions = {}): Promise<SyncResult> {
  const now = options.now ?? new Date();
  const log = options.log ?? (() => {});
  const since = new Date(now.getTime() - (options.sinceDays ?? 2) * DAY_MS);

  // Candidate contracting processes to (re)project.
  const filter = options.suppressAlerts
    ? { id: LLAMADO_ID_REGEX, "tender.tenderPeriod.endDate": { $gte: sourceClock(now) } }
    : {
        id: TENDER_ID_REGEX,
        $or: [{ date: { $gte: since } }, { "tender.tenderPeriod.endDate": { $gte: sourceClock(now) } }],
      };

  const candidateOcids: string[] = [...new Set([
    ...await ReleaseModel.distinct("ocid", filter),
    ...(options.suppressAlerts ? [] : await savedOcids()),
  ])];
  log(`sync-open-calls: ${candidateOcids.length} candidate ocids`);

  const newlyOpenedCompraIds: string[] = [];
  let processed = 0;
  let upserted = 0;
  let inserted = 0;
  // Shared across all batches so the whole run respects one probe budget.
  const probeBudget: ProbeBudget = { remaining: PROBE_MAX_PER_SYNC };
  let pliegoFound = 0;

  for (let i = 0; i < candidateOcids.length; i += OCID_BATCH) {
    const batch = candidateOcids.slice(i, i + OCID_BATCH);
    const releases = (await ReleaseModel.find({ ocid: { $in: batch } })
      .select(RELEASE_FIELDS)
      .lean()) as unknown as ReleaseLike[];

    // Group all releases by ocid → one contracting process each.
    const byOcid = new Map<string, ReleaseLike[]>();
    for (const r of releases) {
      if (!r.ocid) continue;
      const arr = byOcid.get(r.ocid) ?? [];
      arr.push(r);
      byOcid.set(r.ocid, arr);
    }

    // Project every group first, then enrich all of them with one catalog query
    // for just the codes present in this batch (a few thousand, not all 90k).
    const projections: OpenCallProjection[] = [];
    for (const group of byOcid.values()) {
      const proj = projectOpenCall(group, now);
      if (proj) projections.push(proj);
    }
    await enrichBatch(projections);

    // Fill the pliego gap for docs-empty active calls the OCDS feed left bare
    // (mutates projections in place). Bounded by probeBudget across the whole run.
    const attach = await attachProbedPliegos(projections, probeBudget, now);
    pliegoFound += attach.found;

    const ops: Parameters<typeof OpenCallModel.bulkWrite>[0] = [];
    const meta: Array<{ compraId: string; status: OpenCallStatus; publishDate: Date | undefined }> = [];

    for (const proj of projections) {
      processed++;

      // Refresh the pliego signature over the FINAL document set (feed + probed).
      // Stored every sync; a change vs aiSummary.docsSignature marks the cached
      // summary stale so the eager job regenerates it (pliego was modified).
      proj.pliegoDocsSignature = pliegoDocsSignature(proj.documents);

      const { compraId, ...rest } = proj;
      ops.push({
        updateOne: {
          filter: { compraId },
          update: {
            $setOnInsert: { firstSeenAt: now },
            $set: { ...rest, lastSyncedAt: now },
          },
          upsert: true,
        },
      });
      meta.push({ compraId, status: proj.status, publishDate: proj.publishDate });
    }

    if (!ops.length) continue;
    const res = await OpenCallModel.bulkWrite(ops, { ordered: false });
    upserted += (res.modifiedCount ?? 0) + (res.upsertedCount ?? 0);
    inserted += res.upsertedCount ?? 0;

    // upsertedIds keys are indices into `ops` (== `meta`). A newly-INSERTED call
    // in an alertable state is a genuine new opportunity → hand to the matcher.
    if (!options.suppressAlerts) {
      for (const idxStr of Object.keys(res.upsertedIds ?? {})) {
        const m = meta[Number(idxStr)];
        if (m && ALERTABLE.includes(m.status) && !isAlertBacklog(m, now)) newlyOpenedCompraIds.push(m.compraId);
      }
    }
  }

  log(`sync-open-calls: processed ${processed}, upserted ${upserted} (inserted ${inserted}), newly-open ${newlyOpenedCompraIds.length}, pliego-probed +${pliegoFound} (budget left ${probeBudget.remaining})`);
  return { candidateOcids: candidateOcids.length, processed, upserted, inserted, newlyOpenedCompraIds };
}
