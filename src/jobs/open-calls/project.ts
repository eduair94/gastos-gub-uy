/**
 * Projects a set of `releases` docs for ONE compra into the merged OpenCall view.
 *
 * Pure and dependency-light (no DB, no network) so it is exhaustively unit
 * testable. The sync job groups releases by compra and hands each group here.
 *
 * Merge rule (spike-confirmed the full tender object is inline in `releases`):
 * the LATEST tender-phase release (llamado / aclar_llamado / ajuste_llamado) is
 * the authoritative snapshot; pliego documents are UNIONed across all of them so
 * an aclaración that adds a document is not lost.
 */
import { normalizeText } from "../../../shared/utils/text";
import { compraIdFromOcid } from "../../../shared/utils/ocid";
import { sourceClock } from "../../../shared/utils/deadline";
import { pickPartyContact } from "../../../shared/utils/contact-point";
import type { IContactPoint } from "../../../shared/types/database";
import type { CallSource, IOpenCallDocument, IOpenCallItem, OpenCallStatus } from "../../../shared/types/monitor";

export type ReleaseKind =
  | "llamado"
  | "aclar_llamado"
  | "ajuste_llamado"
  | "adjudicacion"
  | "ajuste_adjudicacion"
  | "other";

export function releaseKind(id: string | undefined | null): ReleaseKind {
  if (!id) return "other";
  if (id.startsWith("ajuste_adjudicacion-")) return "ajuste_adjudicacion";
  if (id.startsWith("adjudicacion-")) return "adjudicacion";
  if (id.startsWith("aclar_llamado-")) return "aclar_llamado";
  if (id.startsWith("ajuste_llamado-")) return "ajuste_llamado";
  if (id.startsWith("llamado-")) return "llamado";
  return "other";
}

const TENDER_KINDS: ReleaseKind[] = ["llamado", "aclar_llamado", "ajuste_llamado"];
const AWARD_KINDS: ReleaseKind[] = ["adjudicacion", "ajuste_adjudicacion"];

export interface ReleaseLike {
  id: string;
  ocid: string;
  date?: Date | string | null;
  tag?: string[];
  buyer?: { id?: string; name?: string } | null;
  parties?: Array<{ roles?: string[]; name?: string; contactPoint?: IContactPoint | null }> | null;
  tender?: {
    id?: string;
    title?: string;
    description?: string;
    status?: string;
    procurementMethod?: string;
    procurementMethodDetails?: string;
    tenderPeriod?: { startDate?: Date | string | null; endDate?: Date | string | null } | null;
    enquiryPeriod?: { startDate?: Date | string | null; endDate?: Date | string | null } | null;
    procuringEntity?: { id?: string; name?: string } | null;
    items?: Array<{
      description?: string;
      quantity?: number;
      classification?: { id?: string; description?: string } | null;
      unit?: { id?: string; name?: string } | null;
    }> | null;
    documents?: Array<{
      title?: string;
      description?: string;
      url?: string;
      format?: string;
      datePublished?: Date | string | null;
      documentType?: string;
    }> | null;
  } | null;
  awards?: Array<{ id?: string; date?: Date | string | null }> | null;
}

export interface OpenCallProjection {
  compraId: string;
  /** Falta en un llamado que no viene del feed. */
  ocid?: string | undefined;
  /** Ver `IOpenCall.source`. */
  source?: CallSource | undefined;
  sourceUrl?: string | undefined;
  latestReleaseId: string;
  sourceReleaseIds: string[];
  title: string;
  description?: string | undefined;
  buyer: { id?: string | undefined; name?: string | undefined };
  procuringEntity: { id?: string | undefined; name?: string | undefined };
  contact?: IContactPoint | undefined;
  procurementMethod?: string | undefined;
  procurementMethodDetails?: string | undefined;
  status: OpenCallStatus;
  publishDate?: Date | undefined;
  tenderPeriod?: { startDate?: Date | undefined; endDate?: Date | undefined } | undefined;
  enquiryPeriod?: { startDate?: Date | undefined; endDate?: Date | undefined } | undefined;
  items: IOpenCallItem[];
  classificationSet: string[];
  searchText: string;
  documents: IOpenCallDocument[];
  // Set by the sync's pliego probe (jobs/open-calls/pliego-probe.ts), never by
  // the pure projection itself. Absent here → the sync leaves the stored value
  // untouched on re-sync.
  documentsProbedAt?: Date | undefined;
  // Signature of the final supported pliego documents (feed + probed), set by the sync after the
  // probe so a modified pliego invalidates a stale AI summary. See sync.ts.
  pliegoDocsSignature?: string | undefined;
  awardRef?: { releaseId: string; ocid: string; awardedAt?: Date | undefined } | undefined;
}

function toDate(v: Date | string | null | undefined): Date | undefined {
  if (!v) return undefined;
  const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

export interface DeriveStatusInput {
  latestTenderKind: ReleaseKind;
  tenderStatus?: string | undefined;
  endDate?: Date | undefined;
  hasAward: boolean;
  hasCancellationTag?: boolean | undefined;
}

/**
 * Spike-simplified: the only `tender.status` values that occur in the data are
 * `active` and `cancelled`. Everything else is derived from the deadline, the
 * presence of an award, and which tender event is most recent.
 */
export function deriveStatus(input: DeriveStatusInput, now: Date): OpenCallStatus {
  if (input.hasAward) return "awarded";
  if (input.tenderStatus === "cancelled" || input.hasCancellationTag) return "cancelled";
  if (input.endDate && input.endDate < sourceClock(now)) return "closed";
  if (input.latestTenderKind === "ajuste_llamado") return "amended";
  if (input.latestTenderKind === "aclar_llamado") return "clarification";
  return "open";
}

export function buildSearchText(
  title: string | undefined,
  description: string | undefined,
  items: IOpenCallItem[],
): string {
  const parts: string[] = [];
  if (title) parts.push(title);
  if (description) parts.push(description);
  for (const it of items) {
    if (it.description) parts.push(it.description);
    if (it.classificationLabel) parts.push(it.classificationLabel);
  }
  return normalizeText(parts.join(" "));
}

export interface CatalogLookupEntry {
  rubroTokens: string[];
  canonicalName?: string | undefined;
  synonyms?: string[] | undefined;
  unitName?: string | undefined;
}

/**
 * Enrich a projection with SICE catalog data (pure). For every item whose
 * `classificationId` (== article code) is in the catalog:
 *   - add the article's rubro ANCESTOR TOKENS to `classificationSet`, so a watch
 *     subscribed to a rubro node (F/SF/C/SC token) matches via the same plain set
 *     intersection the matcher already does — no matcher change, no migration;
 *   - prefer the canonical article name as the item label (kills description noise);
 *   - fold the canonical name + synonyms into `searchText` for keyword matching;
 *   - fill a missing item unit from the catalog's official unit.
 * Codes absent from the catalog fall through unchanged (their bare code stays).
 */
export function enrichProjectionWithCatalog(
  p: OpenCallProjection,
  lookup: (code: string) => CatalogLookupEntry | undefined,
): OpenCallProjection {
  const tokens = new Set<string>(p.classificationSet);
  const extra: string[] = [];
  for (const it of p.items) {
    const code = it.classificationId;
    if (!code) continue;
    const cat = lookup(code);
    if (!cat) continue;
    for (const tk of cat.rubroTokens) tokens.add(tk);
    if (cat.canonicalName) {
      it.classificationLabel = cat.canonicalName;
      extra.push(cat.canonicalName);
    }
    if (!it.unit?.name && cat.unitName) it.unit = { id: it.unit?.id, name: cat.unitName };
    for (const syn of cat.synonyms ?? []) extra.push(syn);
  }
  p.classificationSet = Array.from(tokens);
  if (extra.length) p.searchText = normalizeText(`${p.searchText} ${extra.join(" ")}`);
  return p;
}

/** Sort key that tolerates missing dates (undated releases sort earliest). */
function dateMs(r: ReleaseLike): number {
  const d = toDate(r.date);
  return d ? d.getTime() : 0;
}

/**
 * Build the OpenCall projection for one compra's releases, or null when the
 * group carries no tender-phase (llamado) release at all.
 */
export function projectOpenCall(releases: ReleaseLike[], now: Date = new Date()): OpenCallProjection | null {
  if (!releases.length) return null;

  const ocid = releases.find(r => r.ocid)?.ocid;
  if (!ocid) return null;
  const compraId = compraIdFromOcid(ocid);
  if (!compraId) return null;

  const tenderReleases = releases
    .filter(r => TENDER_KINDS.includes(releaseKind(r.id)) && r.tender)
    .sort((a, b) => dateMs(a) - dateMs(b));

  if (!tenderReleases.length) return null;

  const authoritative = tenderReleases[tenderReleases.length - 1]!;
  // Latest-first, so field-level coalescing prefers the most recent value but
  // falls back to an earlier release when the latest is a sparse aclaración/ajuste
  // (which often omit tenderPeriod/items/title). This is what stops most calls
  // showing "sin fecha de cierre": the deadline lives on the base `llamado`.
  const latestFirst = [...tenderReleases].reverse();

  function isEmpty(v: unknown): boolean {
    return v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0);
  }
  function pick<T>(get: (t: NonNullable<ReleaseLike["tender"]>) => T | undefined): T | undefined {
    for (const tr of latestFirst) {
      if (!tr.tender) continue;
      const v = get(tr.tender);
      if (!isEmpty(v)) return v;
    }
    return undefined;
  }

  // Union documents across every tender release, deduped by url.
  const docMap = new Map<string, IOpenCallDocument>();
  for (const tr of tenderReleases) {
    for (const d of tr.tender?.documents ?? []) {
      if (!d?.url || docMap.has(d.url)) continue;
      docMap.set(d.url, {
        title: d.title ?? d.description,
        url: d.url,
        format: d.format,
        datePublished: toDate(d.datePublished),
        documentType: d.documentType,
      });
    }
  }

  const rawItems = pick(t => (t.items && t.items.length ? t.items : undefined)) ?? [];
  const items: IOpenCallItem[] = rawItems.map(it => ({
    description: it.description,
    classificationId: it.classification?.id,
    classificationLabel: it.classification?.description,
    quantity: it.quantity,
    unit: it.unit ? { id: it.unit.id, name: it.unit.name } : undefined,
  }));

  const classificationSet = Array.from(
    new Set(items.map(it => it.classificationId).filter((x): x is string => Boolean(x))),
  );

  const title = pick(t => t.title) || items.find(it => it.description)?.description || `Llamado ${compraId}`;
  const description = pick(t => t.description);

  const buyer = latestFirst.find(r => r.buyer)?.buyer || releases.find(r => r.buyer)?.buyer || {};
  const procuringEntity = pick(t => t.procuringEntity) || {};
  // Contact lives on parties[].contactPoint (procuringEntity/buyer role), not on
  // the denormalized buyer/procuringEntity. Gather across the group's releases.
  const contact = pickPartyContact(releases.flatMap(r => r.parties ?? []));

  const awardRelease = releases.find(r => AWARD_KINDS.includes(releaseKind(r.id)));
  const awardRef = awardRelease
    ? {
        releaseId: awardRelease.id,
        ocid: awardRelease.ocid || ocid,
        awardedAt: toDate(awardRelease.awards?.[0]?.date) ?? toDate(awardRelease.date),
      }
    : undefined;

  const endDate = toDate(pick(t => t.tenderPeriod?.endDate));
  const startDate = toDate(pick(t => t.tenderPeriod?.startDate));
  const enquiryStart = toDate(pick(t => t.enquiryPeriod?.startDate));
  const enquiryEnd = toDate(pick(t => t.enquiryPeriod?.endDate));

  const hasCancellationTag = releases.some(r => (r.tag ?? []).includes("tenderCancellation"));

  const status = deriveStatus(
    {
      latestTenderKind: releaseKind(authoritative.id),
      tenderStatus: pick(t => t.status),
      endDate,
      hasAward: Boolean(awardRef),
      hasCancellationTag,
    },
    now,
  );

  return {
    compraId,
    ocid,
    latestReleaseId: authoritative.id,
    sourceReleaseIds: releases.map(r => r.id),
    title,
    description,
    buyer: { id: buyer.id, name: buyer.name },
    procuringEntity: { id: procuringEntity.id, name: procuringEntity.name },
    ...(contact ? { contact } : {}),
    procurementMethod: pick(t => t.procurementMethod),
    procurementMethodDetails: pick(t => t.procurementMethodDetails),
    status,
    publishDate: toDate(tenderReleases[0]!.date),
    tenderPeriod: { startDate, endDate },
    enquiryPeriod: enquiryStart || enquiryEnd ? { startDate: enquiryStart, endDate: enquiryEnd } : undefined,
    items,
    classificationSet,
    searchText: buildSearchText(title, description, items),
    documents: Array.from(docMap.values()),
    awardRef,
  };
}
