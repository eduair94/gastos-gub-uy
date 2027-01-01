#!/usr/bin/env tsx
// src/jobs/enrich-supplier-contacts.ts
import { promises as dns } from "node:dns";
import { connectToDatabase, disconnectFromDatabase, mongoose } from "../../shared/connection/database";
import { isClaudeBusy } from "../../shared/ai/claude-agent-client";
import { callGeminiOnly, claudeOnlyFromEnv } from "../../shared/ai/structured";
import { SupplierContactModel } from "../../shared/models/supplier_contacts";
import { disableCoreDumps } from "../../shared/utils/core-dumps";
import { alertJobFailure } from "../services/job-alert";
import { geoPoint } from "../../shared/utils/geo-point";
import type { ContactResolver, ContactCandidate, ResolverResult } from "./enrich/types";
import { existingEmailCandidates, mergeCandidates, OFFICIAL, pickPrimary, CONNECTIVITY_DNS_ERROR_CODES } from "./enrich/hygiene";
import { deriveRubros } from "./enrich/rubros";
import { createDeiResolver } from "./enrich/resolvers/dei";
import { createRupeResolver } from "./enrich/resolvers/rupe";
import { createWebsiteResolver } from "./enrich/resolvers/website";
import { createServiceWatch } from "./enrich/service-watch";
import { createBatchPause } from "./enrich/batch-pause";
import { createWebSearchResolver } from "./enrich/resolvers/web-search";
import { createImpoResolver } from "./enrich/resolvers/impo";
import { createGoogleMapsResolver } from "./enrich/resolvers/google-maps";
import { createGeminiJudge } from "./enrich/match-judge";
import { fetchHtml, search, searchGazette, findPlace, placeDetails } from "./enrich/backends";
import { crawl4aiBaseUrl, crawl4aiToken, createCrawl4aiTransport } from "./enrich/crawl4ai";
import { createGoogleSearch, googleSearchUrl } from "./enrich/google-search";
import { identifyingWord, siteOf } from "./enrich/ownership";
import { isRejectedSite } from "./enrich/rejected-sites";
import { ConfirmationError, createWebsiteVerifier, createWebsiteJudge, isDirectoryUrl, websiteSourceRank } from "./enrich/website-verify";
import {
  awardedReviewedTodayQuery,
  CONTACT_ENRICHMENT_VERSION,
  MAPS_ENRICHMENT_VERSION,
  mapsContactQuery,
  mergeStoredPlace,
  registryContactQuery,
  searchBacklogDue,
  searchBacklogQuery,
  searchRetryDue,
  searchRetryQuery,
  registryContactToSupplier,
  type EnrichmentSupplier,
} from "./enrich/candidates";
import type { PlaceInfo } from "./enrich/types";
import type { EnrichmentMethod, FieldSource, IPhoneEntry, ISocialLink, WebsiteSource } from "../../shared/models/supplier_contacts";

function arg(name: string): string | undefined {
  const hit = process.argv.find(a => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : undefined;
}
const flag = (name: string) => process.argv.includes(`--${name}`);
const digits = (s: string) => (s || "").replace(/\D/g, "");
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const POPULATION_STATE_ID = "supplier-contact-enrichment-population-v1";
const MAPS_POPULATION_STATE_ID = "supplier-contact-enrichment-maps-population-v1";
const CRAWLER_RETRY_MS = 5 * 60_000;
/** Tantas fallas seguidas del buscador o del juez son un servicio caído: el lote se corta. */
const SEARCH_FAILURES = 10;
/**
 * El primer filtro es siempre de Gemini. Claude sólo confirma lo aceptado, hasta la reserva común.
 * El 28-12-2026 los dos pasos gastaron 450 de las 600 llamadas de Claude en hora y media.
 */
const CONFIRM_RESERVE = 150;

async function mapLimit<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (true) {
      const index = next++;
      if (index >= items.length) return;
      await fn(items[index]!);
    }
  });
  await Promise.all(workers);
}

function enrichmentMethod(name: ContactResolver["name"]): EnrichmentMethod | null {
  if (name === "website" || name === "webSearch") return "crawl4ai";
  if (name === "googleMaps" || name === "dei" || name === "rupe" || name === "impo") return name;
  return null;
}

function hasResolverEvidence(result: ResolverResult): boolean {
  return result.emails.length > 0 || !!result.website || !!result.phone
    || !!result.phones?.length || !!result.websitePhone || !!result.websiteAddress
    || !!result.contactFormUrl || !!result.socialLinks?.length || !!result.place;
}

async function main() {
  const dryRun = flag("dry-run");
  const limit = Number(arg("limit") ?? "100");
  const minPriority = Number(arg("minPriority") ?? "0");
  const staleDays = Number(arg("stale-days") ?? "90");
  const registryOnly = flag("registry-only");
  const allPopulations = flag("all-populations");
  const mapsOnly = flag("maps-only");
  const targetSupplierId = arg("supplier-id");
  const loop = flag("loop");
  const requireCrawl4ai = flag("require-crawl4ai");
  const requireGoogleMaps = flag("require-google-maps");
  const concurrency = Math.max(1, Number(arg("concurrency") ?? process.env.CONTACT_ENRICHMENT_CONCURRENCY ?? "6"));
  const pauseMs = Math.max(1_000, Number(arg("pause-ms") ?? "60000"));
  const wanted = new Set((arg("sources")
    ?? (mapsOnly ? "dei,rupe,googleMaps" : "dei,rupe,website,webSearch,impo,googleMaps")).split(","));
  const populationStateId = mapsOnly ? MAPS_POPULATION_STATE_ID : POPULATION_STATE_ID;

  // DNS canary: if the runtime can't reach a resolver at all, mxValid() will
  // (correctly, per hygiene.ts) return false for every domain over the whole
  // run — draining every primaryEmail to null while the job still exits 0.
  // Prove DNS works, against a name that will always have MX records, before
  // touching the DB.
  if (!mapsOnly) {
    try {
      await dns.resolveMx("gmail.com");
    } catch (e: any) {
      if (CONNECTIVITY_DNS_ERROR_CODES.has(e?.code)) {
        console.error(
          "❌ DNS unavailable in this environment; MX validation would mark every email invalid " +
          "— aborting to avoid writing an all-null dataset. Run on a network-capable host.",
        );
        throw new Error("DNS unavailable; refusing to run contact enrichment");
      }
      // Anything else (e.g. gmail.com genuinely returning no records) is not a
      // connectivity failure — DNS clearly works enough to give a definitive
      // answer, so proceed.
    }
  }

  await connectToDatabase();
  const db = mongoose.connection.db!;

  // dei → webSearch → website → impo: dei/webSearch may discover a domain
  // that website then deep-crawls; the { ...input, website } threading below
  // carries it forward, and mergeCandidates keeps whichever source has the
  // higher confidence regardless of resolve order.
  // Fetch/search transport: crawl4ai (headless, server-side, JS-capable, paced to
  // avoid rate-limits) when CRAWL4AI_BASE_URL is set; else the direct axios backends.
  const usesCrawl4ai = wanted.has("website") || wanted.has("webSearch");
  const c4Base = usesCrawl4ai ? crawl4aiBaseUrl() : null;
  if (requireCrawl4ai && !c4Base) throw new Error("CRAWL4AI_BASE_URL is required for this enrichment worker");
  const transport = c4Base ? createCrawl4aiTransport({ baseUrl: c4Base, token: crawl4aiToken() }) : null;
  const fetchHtmlX = transport?.fetchHtml ?? fetchHtml;
  const googleUrl = wanted.has("webSearch") ? googleSearchUrl() : null;
  const watch = createServiceWatch(SEARCH_FAILURES);
  // Aparte: sin la confirmación de Claude el resto del trabajo sigue. Avisa una vez y no pausa.
  const confirmWatch = createServiceWatch(SEARCH_FAILURES);
  let confirmAlerted = false;
  const google = googleUrl ? createGoogleSearch(googleUrl) : null;
  // Cada búsqueda puede ser paga y cada sitio nuevo gasta una llamada de Claude: la cola avanza con tope.
  const backlogPerDay = google ? Math.max(0, Number(arg("backlog-per-day") ?? "0")) : 0;
  // DuckDuckGo pide un captcha por horas: no cuenta como caído, el resto de las fuentes sigue trabajando.
  const searchX: typeof search | NonNullable<typeof google> = google
    ? async query => { const hits = await google(query); watch.report("buscador", hits !== null); return hits; }
    : transport?.search ?? search;
  if (wanted.has("webSearch")) console.log(`🔎 buscador: ${googleUrl ? "Google" : "DuckDuckGo"}`);
  if (c4Base) console.log(`🕷️  crawl4ai transport: ${c4Base} (min interval ${process.env.CRAWL4AI_MIN_INTERVAL_MS ?? 1500}ms)`);
  else if (usesCrawl4ai) console.warn("⚠️ CRAWL4AI_BASE_URL unset — using direct axios fetch (no JS render; DuckDuckGo rate-limits sooner).");

  const resolvers: ContactResolver[] = [];
  if (wanted.has("dei")) resolvers.push(createDeiResolver(db));
  // rupe runs right after dei: both are official, in-Mongo, false-positive-free by
  // RUT. DEI's place still wins the first-non-null race for its 2.4k suppliers;
  // rupe fills the ~90% DEI never covers. Emits no emails/website — never clobbers those.
  if (wanted.has("rupe")) resolvers.push(createRupeResolver(db));
  if (wanted.has("webSearch")) {
    // Website discovery is verified when a Gemini key is present (match-score
    // prefilter → judge, fails closed); without it, discovery runs UNVERIFIED
    // (first hit that loads) rather than silently accepting a wrong domain.
    const apiKey = process.env.GEMINI_API_KEY;
    const identifies = identifyingWord((await SupplierContactModel.find({}, { name: 1, _id: 0 }).lean()).map(c => c.name ?? ""));
    const claude = claudeOnlyFromEnv(CONFIRM_RESERVE);
    const confirm: typeof claude = claude && (async options => {
      const answer = await claude<any>(options);
      confirmWatch.report("confirmación de Claude", true);
      return answer;
    });
    const judge = apiKey ? createWebsiteJudge({ apiKey, call: callGeminiOnly, confirm }) : null;
    const verifyWebsite = judge ? createWebsiteVerifier({
      judge: async pairs => {
        try {
          const verdicts = await judge(pairs);
          watch.report("juez", true);
          return verdicts;
        } catch (error) {
          // Con la cuota agotada la ficha queda sin terminar y se reintenta: no es una falla.
          const unconfirmed = error instanceof ConfirmationError;
          watch.report("juez", unconfirmed, error);
          if (unconfirmed && !isClaudeBusy(error.reason)) confirmWatch.report("confirmación de Claude", false, error.reason);
          throw error;
        }
      },
      identifies,
    }) : undefined;
    if (!apiKey) console.warn("⚠️ webSearch: GEMINI_API_KEY unset — discovered websites are UNVERIFIED (first hit that loads).");
    resolvers.push(createWebSearchResolver({
      search: searchX,
      fetchHtml: fetchHtmlX,
      ...(verifyWebsite ? { verifyWebsite } : {}),
    }));
  }
  if (wanted.has("website")) resolvers.push(createWebsiteResolver(fetchHtmlX));
  if (wanted.has("impo")) resolvers.push(createImpoResolver(searchGazette));
  // googleMaps runs LAST so DEI's official address/geo/phone win the first-non-null
  // race; Maps only fills the gap. Needs GEMINI_API_KEY for the match judge.
  if (wanted.has("googleMaps")) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      if (requireGoogleMaps) throw new Error("GEMINI_API_KEY is required for Google Maps match verification");
      console.warn("⚠️ googleMaps requested but GEMINI_API_KEY is unset — skipping the match judge would accept false matches; resolver NOT registered.");
    } else {
      resolvers.push(createGoogleMapsResolver({ findPlace, placeDetails, judge: createGeminiJudge({ apiKey, call: callGeminiOnly }) }));
    }
  }

  let crawlerFailures = 0;
  const nextPause = createBatchPause(allPopulations && !registryOnly ? 2 : 1, pauseMs);
  do {
  let processRegistry = registryOnly;
  if (allPopulations && !registryOnly) {
    const state = await db.collection("contact_enrichment_state").findOne({ _id: populationStateId as any });
    if (state?.nextPopulation === "registry" || state?.nextPopulation === "awarded") {
      processRegistry = state.nextPopulation === "registry";
    } else {
      // Start with whichever population has fewer current-version checkpoints. Subsequent
      // batches persist their successor so PM2/deploy restarts cannot starve
      // one population by resetting an in-memory counter.
      const [registryDone, awardedDone] = await Promise.all([
        db.collection("supplier_contacts").countDocuments({
          neverAwarded: true,
          ...(mapsOnly
            ? { mapsEnrichmentVersion: MAPS_ENRICHMENT_VERSION }
            : { enrichmentVersion: CONTACT_ENRICHMENT_VERSION }),
        }),
        db.collection("supplier_contacts").countDocuments({
          neverAwarded: { $ne: true },
          ...(mapsOnly
            ? { mapsEnrichmentVersion: MAPS_ENRICHMENT_VERSION }
            : { enrichmentVersion: CONTACT_ENRICHMENT_VERSION }),
        }),
      ]);
      processRegistry = registryDone <= awardedDone;
    }
  }
  // Awarded suppliers retain spend-priority ordering. RUPE-only suppliers are
  // read directly from supplier_contacts because they have no supplier_pattern.
  const staleBefore = new Date(Date.now() - staleDays * 864e5);
  const retry = searchRetryQuery();
  const backlogOpen = !processRegistry && backlogPerDay > 0
    && await db.collection("supplier_contacts").countDocuments(awardedReviewedTodayQuery()) < backlogPerDay;
  const backlog = searchBacklogQuery();
  const suppliers: EnrichmentSupplier[] = processRegistry
    ? (await db.collection("supplier_contacts")
      .find({
        ...(mapsOnly ? mapsContactQuery(staleBefore) : registryContactQuery(staleBefore)),
        ...(targetSupplierId ? { supplierId: targetSupplierId } : {}),
      }, { projection: { supplierId: 1, name: 1 } })
      .sort(mapsOnly ? { mapsEnrichedAt: 1, _id: 1 } : { enrichedAt: 1, _id: 1 })
      .limit(limit)
      .toArray()).map(registryContactToSupplier)
    : (await db.collection("supplier_patterns").aggregate([
      ...(targetSupplierId ? [{ $match: { supplierId: targetSupplierId } }] : []),
      { $sort: { totalValue: -1 } },
      { $lookup: { from: "supplier_contacts", localField: "supplierId", foreignField: "supplierId", as: "contact" } },
      { $set: { contact: { $arrayElemAt: ["$contact", 0] } } },
      { $match: mapsOnly
        ? { $or: [
          { "contact.mapsEnrichmentVersion": { $ne: MAPS_ENRICHMENT_VERSION } },
          { "contact.mapsEnrichedAt": null },
          { "contact.mapsEnrichedAt": { $exists: false } },
          { "contact.mapsEnrichedAt": { $lt: staleBefore } },
        ] }
        : { $or: [
          { "contact.enrichmentVersion": { $ne: CONTACT_ENRICHMENT_VERSION } },
          { "contact.enrichedAt": null },
          { "contact.enrichedAt": { $exists: false } },
          { "contact.enrichedAt": { $lt: staleBefore } },
          { "contact.website": null, "contact.webSearchBlockedAt": retry.webSearchBlockedAt },
          ...(backlogOpen ? [{ "contact.website": null, "contact.enrichedAt": backlog.enrichedAt }] : []),
        ] } },
      { $project: { supplierId: 1, name: 1, totalValue: 1, totalContracts: 1 } },
      { $limit: limit },
    ], { maxTimeMS: 120_000 }).toArray()).map(s => ({
        supplierId: String(s.supplierId ?? ""),
        name: String(s.name ?? ""),
        totalValue: Number(s.totalValue ?? 0),
        totalContracts: Number(s.totalContracts ?? 0),
      }));

  // Un rastreador que no anda devuelve vacío en todo. Sin esta prueba, el job marcó 2.826 fichas como
  // revisadas entre septiembre y diciembre de 2026 sin haber leído un solo sitio.
  if (transport && suppliers.length) {
    const failure = await transport.check();
    if (failure) {
      const message = `crawl4ai no responde (${failure}); ninguna ficha se marca como revisada`;
      if (!loop) throw new Error(message);
      console.error(`❌ ${message}; reintento en ${CRAWLER_RETRY_MS / 60_000} min`);
      if (++crawlerFailures >= 2) await alertJobFailure("enrich-supplier-contacts", 1, message);
      await sleep(CRAWLER_RETRY_MS);
      continue;
    }
    crawlerFailures = 0;
  }

  let processed = 0;
  let errors = 0;
  let unread = 0;
  let blocked = 0;
  await mapLimit(suppliers, concurrency, async (s) => {
    const supplierId = String(s.supplierId);
    const priorityScore = Number(s.totalValue ?? 0) / Math.max(1, Number(s.totalContracts ?? 1));
    if (priorityScore < minPriority) return;
    if (watch.outage() || transport?.down()) { unread++; return; }
    const readMark = transport?.mark();

    // Resolvers are already individually guarded (the .catch below); this
    // guards the DB ops so a transient Mongo error on ONE supplier doesn't
    // abort the whole batch.
    try {
      const existing = await SupplierContactModel.findOne({ supplierId }, {
        enrichedAt: 1, status: 1, emails: 1, website: 1, websiteSource: 1, phone: 1, phoneSource: 1,
        address: 1, locality: 1, lat: 1, lng: 1, hours: 1, mapsUrl: 1, placeId: 1, placeSource: 1,
        phones: 1, websitePhone: 1, websiteAddress: 1, contactFormUrl: 1, socialLinks: 1,
        enrichmentMethods: 1, rupeEstado: 1, enrichmentVersion: 1, webSearchBlockedAt: 1,
        mapsEnrichedAt: 1, mapsEnrichmentVersion: 1, primaryEmail: 1, rubros: 1,
      }).lean();
      if (existing) {
        const fresh = mapsOnly
          ? existing.mapsEnrichmentVersion === MAPS_ENRICHMENT_VERSION
            && existing.mapsEnrichedAt && existing.mapsEnrichedAt > staleBefore
          : existing.enrichmentVersion === CONTACT_ENRICHMENT_VERSION
            && existing.status !== "pending" && existing.enrichedAt && existing.enrichedAt > staleBefore
            && !searchRetryDue(existing) && !(backlogOpen && searchBacklogDue(existing));
        if (fresh) return;
      }

      const rut = digits(supplierId);
      const name = String(s.name ?? "");
      // El juez de sitios los necesita: distinguen a la empresa de otra con el mismo nombre.
      const rubros = mapsOnly ? (existing?.rubros ?? []) : await deriveRubros(db, supplierId, 5).catch(() => existing?.rubros ?? []);
      const input = { supplierId, rut, name, website: null as string | null, sells: rubros.map(r => r.label) };

      // Website reconciliation by PROVENANCE (see websiteSourceRank): a
      // previously-stored domain is reused as deep-crawl input AND a starting
      // point — but only if it is not a third-party directory (those are dropped
      // so this run re-derives a real site), and a higher-provenance domain
      // (official dei/rupe, or a crawl4ai-VERIFIED one) OVERRIDES a stale,
      // unverified seed. This is what stops a re-run from re-stamping an old
      // "first hit that loaded" directory URL forever.
      // A fresh crawl adds evidence; it must not replace previously validated
      // addresses. This keeps person-level directory contacts alongside newer
      // first-party addresses while hygiene still rejects invalid/junk entries.
      const all: ContactCandidate[] = existingEmailCandidates(existing?.emails);
      const seededSite = existing?.website && !isDirectoryUrl(existing.website) ? existing.website : null;
      let website: string | null = seededSite;
      let websiteSource: WebsiteSource | null = seededSite ? (existing?.websiteSource ?? null) : null;
      let websiteRank = seededSite ? websiteSourceRank(websiteSource) : -1;
      let phone: string | null = existing?.phone ?? null;
      let phoneSource: FieldSource | null = existing?.phoneSource ?? null;
      const fieldRank = (source: FieldSource | null | undefined) => source === "dei" || source === "rupe" ? 3 : source === "website" ? 2 : source === "googleMaps" ? 1 : 0;
      let phoneRank = fieldRank(phoneSource);
      const phones = new Map<string, IPhoneEntry>();
      const addPhone = (entry: IPhoneEntry): void => {
        const normalized = entry.phone.replace(/\D/g, "") || entry.phone.trim().toLowerCase();
        const key = `${normalized}|${entry.source}`;
        const previous = phones.get(key);
        if (!previous || entry.confidence > previous.confidence
          || (!previous.sourceUrl && entry.sourceUrl)) phones.set(key, entry);
      };
      for (const entry of existing?.phones ?? []) addPhone(entry);
      if (phone && phoneSource) {
        addPhone({ phone, source: phoneSource, sourceUrl: null, confidence: fieldRank(phoneSource) / 3 });
      }
      let websitePhone: string | null = existing?.websitePhone ?? null;
      if (websitePhone) addPhone({ phone: websitePhone, source: "website", sourceUrl: existing?.website ?? null, confidence: 0.8 });
      let websiteAddress: string | null = existing?.websiteAddress ?? null;
      let contactFormUrl: string | null = existing?.contactFormUrl ?? null;
      const socialLinks = new Map<string, ISocialLink>((existing?.socialLinks ?? []).map(link => [link.url, {
        ...link,
        source: link.source ?? "website",
        sourceUrl: link.sourceUrl ?? existing?.website ?? null,
      }]));
      const enrichmentMethods = new Set<EnrichmentMethod>(existing?.enrichmentMethods ?? []);
      let rupeEstado: string | null = existing?.rupeEstado ?? null;
      for (const resolver of resolvers) {
        if (resolver.name === "webSearch" || resolver.name === "website") enrichmentMethods.add("crawl4ai");
        else if (resolver.name === "googleMaps" || resolver.name === "dei" || resolver.name === "rupe" || resolver.name === "impo") {
          enrichmentMethods.add(resolver.name);
        }
      }
      let webSearchBlocked = false;
      let place: PlaceInfo | null = null;
      let mapsEvidence: PlaceInfo | null = null;
      let rupe: ResolverResult | undefined;
      for (let i = 0; i < resolvers.length; i++) {
        const r = resolvers[i];
        // Una búsqueda no puede reemplazar un sitio ya verificado: ahorra la consulta y el juez.
        if (r.name === "webSearch" && websiteRank >= websiteSourceRank("webSearch")) continue;
        let res: ResolverResult;
        try {
          res = await r.resolve({
            ...input,
            website,
            knownAddress: place?.address ?? existing?.address ?? null,
            knownLocality: place?.locality ?? existing?.locality ?? null,
            knownWebsiteAddress: websiteAddress,
          });
        } catch (error) {
          const status = Number((error as any)?.response?.status);
          // Quota throttles and network failures must remain uncheckpointed so
          // a later batch retries them. A proxy 5xx already exhausted seven
          // retries; checkpoint it as attempted to avoid a permanent hot loop.
          if (mapsOnly && r.name === "googleMaps"
            && (status === 429 || !Number.isFinite(status))) throw error;
          res = { emails: [] as ContactCandidate[] };
        }
        // Google Maps también trae la ficha de la empresa parecida: su teléfono y su horario son tan ajenos como el sitio.
        // Lo que declaró un registro oficial vale.
        if (!OFFICIAL.has(res.websiteSource ?? "") && isRejectedSite(rut, siteOf(res.website))) continue;
        const method = enrichmentMethod(r.name);
        if (method && hasResolverEvidence(res)) enrichmentMethods.add(method);
        all.push(...res.emails);
        if (res.searchBlocked) webSearchBlocked = true;
        if (res.website && !isDirectoryUrl(res.website)) {
          const rr = websiteSourceRank(res.websiteSource);
          if (rr > websiteRank) { website = res.website; websiteSource = res.websiteSource ?? null; websiteRank = rr; }
        }
        if (res.phone && fieldRank(res.phoneSource) > phoneRank) {
          phone = res.phone; phoneSource = res.phoneSource ?? null; phoneRank = fieldRank(phoneSource);
        }
        for (const entry of res.phones ?? []) addPhone({ ...entry, sourceUrl: entry.sourceUrl ?? null });
        if (res.phone && res.phoneSource && !(res.phones?.length)) {
          addPhone({
            phone: res.phone,
            source: res.phoneSource,
            sourceUrl: null,
            confidence: fieldRank(res.phoneSource) / 3,
          });
        }
        websitePhone = res.websitePhone ?? websitePhone;
        websiteAddress = res.websiteAddress ?? websiteAddress;
        contactFormUrl = res.contactFormUrl ?? contactFormUrl;
        for (const link of res.socialLinks ?? []) socialLinks.set(link.url, link);
        if (r.name === "rupe") rupe = res;
        if (res.rupeEstado) rupeEstado = res.rupeEstado;
        if (res.place?.source === "googleMaps") mapsEvidence = res.place;
        if (!place && res.place) place = res.place;
        // Crawl4AI owns its global start-rate gate; the supplier worker pool
        // bounds the remaining backends, so no completed-request delay is needed.
      }

      if (transport && readMark && !(await transport.trusted(readMark))) { unread++; return; }

      const emails = mapsOnly ? (existing?.emails ?? []) : await mergeCandidates(all);
      const primaryEmail = mapsOnly ? (existing?.primaryEmail ?? pickPrimary(emails, website)) : pickPrimary(emails, website);
      const hasContact = emails.length > 0 || phones.size > 0 || !!website || !!phone || !!websitePhone || !!websiteAddress || !!contactFormUrl || socialLinks.size > 0;
      const status = hasContact ? "enriched" : "no_contact";
      // RUPE/DEI remain authoritative for the registered address. A verified
      // Maps listing supplies its coordinates, hours and clickable evidence.
      const storedPlace = mergeStoredPlace(place, existing ?? {}, mapsEvidence, rupe);
      const location = geoPoint(storedPlace.lat, storedPlace.lng);

      processed++;
      if (webSearchBlocked) blocked++;
      if (dryRun) {
        console.log(`${processed}. ${name} — ${primaryEmail ?? "(none)"} [${emails.length} email(s), ${rubros.length} rubro(s)]${place ? ` 📍${place.source}${phone ? " 📞" : ""}` : ""}`);
        return;
      }
      const now = new Date();
      const set = mapsOnly
        ? {
          supplierId, rut, name, website, websiteSource, phone, phoneSource,
          phones: [...phones.values()],
          enrichmentMethods: [...enrichmentMethods],
          rupeEstado,
          ...storedPlace,
          location,
          status,
          priorityScore,
          mapsEnrichedAt: now,
          mapsEnrichmentVersion: MAPS_ENRICHMENT_VERSION,
        }
        : {
          supplierId, rut, name, emails, primaryEmail, website, websiteSource, phone, phoneSource,
          phones: [...phones.values()], websitePhone, websiteAddress, contactFormUrl, socialLinks: [...socialLinks.values()],
          enrichmentMethods: [...enrichmentMethods],
          rupeEstado,
          ...storedPlace,
          location,
          webSearchBlockedAt: webSearchBlocked ? now : null,
          rubros, status, priorityScore, enrichedAt: now, enrichmentVersion: CONTACT_ENRICHMENT_VERSION,
        };
      await SupplierContactModel.updateOne({ supplierId }, { $set: set }, { upsert: true });
      if (processed % 25 === 0) console.log(`   …${processed}/${limit}`);
    } catch (e) {
      errors++;
      if (!mapsOnly) {
        await SupplierContactModel.updateOne(
          { supplierId },
          // La marca de búsqueda la trae de vuelta a los 7 días: sin ella no volvería por un año.
          { $set: { status: "error", enrichedAt: new Date(), webSearchBlockedAt: new Date() } },
        ).catch(() => undefined);
      }
      console.error(`   ⚠️ supplier ${supplierId} failed, skipping:`, e instanceof Error ? e.message : e);
    }
  });

  const withEmail = await SupplierContactModel.countDocuments({ primaryEmail: { $ne: null } });
  console.log(`✅ processed ${processed} ${processRegistry ? "RUPE-only" : "awarded"}; supplier_contacts with a primary email: ${withEmail}; errors: ${errors}; búsquedas sin terminar: ${blocked}`);
  const outage = watch.outage();
  if (unread && !outage) console.error(`❌ crawl4ai dejó de responder: ${unread} fichas quedan pendientes`);
  if (allPopulations && !registryOnly) {
    await db.collection("contact_enrichment_state").updateOne(
      { _id: populationStateId as any },
      { $set: { nextPopulation: processRegistry ? "awarded" : "registry", updatedAt: new Date() } },
      { upsert: true },
    );
  }
  const pause = nextPause(processed + errors + unread);
  if (outage) {
    const message = `${outage}; ${unread} fichas quedan pendientes`;
    if (!loop) throw new Error(message);
    const { alert, waitMs } = watch.settle();
    console.error(`❌ ${message}; reintento en ${waitMs / 60_000} min`);
    if (alert) await alertJobFailure("enrich-supplier-contacts", 1, message);
    await sleep(waitMs);
    continue;
  }
  if (confirmWatch.outage() && !confirmAlerted) {
    console.error(`❌ ${confirmWatch.outage()}: los sitios nuevos quedan sin terminar`);
    // Otro aviso del mismo job en las últimas 12 horas lo calla: se prueba de nuevo en la próxima tanda.
    confirmAlerted = await alertJobFailure("enrich-supplier-contacts", 1, confirmWatch.outage()!);
  }
  if (loop) {
    // Una ficha sin leer vuelve en el próximo lote y su búsqueda se paga otra vez: se espera al rastreador.
    const waitMs = unread ? CRAWLER_RETRY_MS : pause;
    console.log(`⏳ next enrichment batch in ${Math.round(waitMs / 1000)}s`);
    await sleep(waitMs);
  }
  } while (loop);
  await disconnectFromDatabase();
}

disableCoreDumps();
main().catch(e => { console.error("❌ enrich-supplier-contacts failed:", e); process.exit(1); });
