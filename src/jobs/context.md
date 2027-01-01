# src/jobs/ — analytical + enrichment jobs

This directory holds every offline computation in gastos-gub. Jobs turn the raw OCDS `releases` collection into the precomputed collections the Nuxt app reads (`dashboard_metrics`, `spending_trends`, `top_entities`, `category_distribution`, `supplier_patterns`, `buyer_patterns`, `product_analytics`, `organism_group_stats`, `dept_indicators`, `provider_anomaly_*`). Jobs also run the statistical price-anomaly detector and its Gemini second-stage triage, the open-calls → alerts → webhooks pipeline, and the enrichment loaders (SICE catalog, DEI, exchange rates, supplier contacts).

Nothing here sits on the request path. [`src/cronserver.ts`](../cronserver.ts) spawns each job as a child process (`runJobProcess`, cronserver.ts:137); you can also run one by hand with `npx tsx`. Top-level `*.ts` files are entrypoints. Subdirectories are their libraries, kept I/O-free where possible so `tests/unit/` can import them.

## Map

### Entrypoints (top-level `*.ts`)

| Path | Purpose |
|---|---|
| [detect-anomalies.ts](detect-anomalies.ts) | Stage 1 builds price baselines per {classificationId, currency, canonicalUnit} → `item_price_baselines`. Stage 2 scores award item unit prices with a robust log modified z-score, then reconciles `anomalies`; the self-healing delete stays scoped to rescanned releases. Applies the legal timbre schedule ([shared/timbre-values.ts](../../shared/timbre-values.ts)); `--classification=<id>` repairs a single code. Exports `rescoreReleaseIds`, `anomalyContentVersion`, `AnomalyDetector`, `parseArgs`. **Contains a NUL byte — see Gotchas.** |
| [score-anomalies-ai.ts](score-anomalies-ai.ts) | Gemini second-stage triage of `price_spike` flags → advisory `anomalies.aiVerdict {explainable, category, reason, analysis, evidence, confidence, usedFeatures, dataVersion}`. Incremental via `dataVersion`. Joins `releases.date` so bounded batches take the newest purchases first. Also writes `contract_item_features` (scrape cache) and `data/anomaly-ai-verdicts/*.json`. |
| [refresh-analytics.ts](refresh-analytics.ts) | Rebuilds `supplier_patterns` + `buyer_patterns`, then compute-then-swaps `spending_trends`, `top_entities`, `category_distribution`, `dashboard_metrics` (`swapCollection`, refresh-analytics.ts:600). `lastAwardAt` es la última adjudicación y el `lastmod` del sitemap. `lastUpdated` es la hora de la corrida. Después de escribir, [lib/prune-untouched.ts](lib/prune-untouched.ts) borra las fichas de proveedor que la corrida no escribió, hasta el 2 % de la colección. |
| [refresh-product-analytics.ts](refresh-product-analytics.ts) | Rollup per catalogue code → `product_analytics`. Swaps by `dataVersion`. Reads `releases` + `sice_catalog`. |
| [refresh-product-variants.ts](refresh-product-variants.ts) | For catalogue codes carrying an unexplained anomaly: samples awards, caches características, rolls up Marca/Presentación/… → `product_variants`. |
| [refresh-organism-groups.ts](refresh-organism-groups.ts) | Weekly capped spend per `buyer.id`, folded into the `ORGANISM_GROUPS` taxonomy → `organism_group_stats`. |
| [refresh-spending-trend.ts](refresh-spending-trend.ts) | Daily year-over-year spending decomposition → `spending_trend`. Rebuilds every amount from `amount.totalAmounts` at its OWN month's FX (NOT `primaryAmount`), deflates by the month's UI, and drops as artefacts the releases whose REAL value clears 5e10. Writes the exact base+inflation+entrants+exits+panel bridge. `--ai` lets Gemini reword the sentences (rejected unless the digits are identical). |
| [press/refresh-press.ts](press/refresh-press.ts) | Cada media hora. Un pedido por medio de `shared/press/outlets.ts` → `press_items`, `press_outlets`. Guarda título, medio, fecha, sección y enlace. Nunca el cuerpo. |
| [press/update-trackings.ts](press/update-trackings.ts) | Después del anterior. Suma notas y votaciones a `trackings`. No usa un modelo. Los textos de un curado salen de `shared/press/seed`: una corrección se publica con el deploy. |
| [press/open-trackings.ts](press/open-trackings.ts) | 09:22 y 18:22. Abre un tema con un hecho oficial y tres dueños de medios. Publica sin que nadie lo lea: el riesgo aceptado está en el diseño. Un nombre propio nunca es una palabra del tema. **NUNCA pases un titular de un medio al modelo**: es la política que publica `app/data/agenda.ts`. El modelo no redacta: elige oraciones de la noticia de Presidencia, y el código las copia. Topes: 2 aperturas y 6 llamadas por día. Lo rechazado queda `propuesto` con `rejectedReasons`. |
| [refresh-integrity-signals.ts](refresh-integrity-signals.ts) | **Señales de gestión.** One doc per `buyer.id` over a trailing 36-month window → `integrity_signals`, with five measured indicators (supplier concentration, award bursts, direct-award share, express bidding windows, unexplained price flags). Levels are a POPULATION PERCENTILE (p90/p97) plus an absolute floor, not fixed bars. Compute-then-swap with a `$lt` sweep and a write-count check. |
| [refresh-dept-indicators.ts](refresh-dept-indicators.ts) | Weekly indicators per (buyer.id, year) for the 19 Intendencias (80-1…98-1) → `dept_indicators`. COLLSCANs over `releases` + `anomalies`. |
| [cross-provider-anomalies.ts](cross-provider-anomalies.ts) | Groups AI-unexplained flags (`UNEXPLAINED_PRICE` in [unexplained.ts](../../shared/utils/unexplained.ts): la IA no halló motivo y el precio es ≥ 1,5× el techo) by supplier/buyer → `provider_anomaly_stats` + `provider_anomaly_summary`. |
| [reconcile-award-amendments.ts](reconcile-award-amendments.ts) | Merges `ajuste_adjudicacion` (tag `awardUpdate`) item deltas into the base `adjudicacion-*` release, recomputes `amount`, re-scores via `rescoreReleaseIds`. See [Conventions](#conventions). |
| [repair-missing-currency.ts](repair-missing-currency.ts) | One pass. Writes USD on the prices the feed published without a currency (rule: [feed-currency.ts](../../shared/utils/feed-currency.ts)) and recomputes `amount`. Marks completion in `data_repairs`, so later runs exit at once. Runs before `correct-lumpsum-artifacts`. |
| [sync-portal-releases.ts](sync-portal-releases.ts) + [portal/](portal/) | Purchases the monthly OCDS feed omits: ids that start with `i` (list and reason: [integrated-buyers.ts](../../shared/integrated-buyers.ts)). `--calls` hourly, before `sync-open-calls`. `--awards` nightly at 21:30, newest day first, one `portal_days` doc per finished day. An empty day stays open until an older day lists purchases in the same run. The run fails after 14 empty days in a row, or when 3 weekdays up to yesterday list nothing. The portal published nothing from 23 to 29-10-2026. Writes through `ReleaseUploaderNew.processReleasesFromWeb`. Never write a second path. |
| [verify-currencies.ts](verify-currencies.ts) | The feed gives `UYI` for both UI and UR (1 UR ≈ 290 UI) and no currency at all for «U$S B», «GUAR» or «PAR»; loaders fill those with USD and set `currencyInferred`. Reads the official page, largest first, and writes the currency it states ([shared/utils/portal-currency.ts](../../shared/utils/portal-currency.ts)). Marker: `currencyCheckedAt`, cleared by the loaders. Nightly at 21:30, 1,500 pages. |
| [daily-newsletter.ts](daily-newsletter.ts) | Edición diaria, 08:30. Lleva las notas del día y las adjudicaciones del día ANTERIOR (`expensesDay`). En cada corrida vuelve a medir las cifras de la última semana. Sin nota no hay edición. Comparte con el semanal [lib/top-expenses.ts](lib/top-expenses.ts), que pasa la ventana al reloj del registro. |
| [correct-lumpsum-artifacts.ts](correct-lumpsum-artifacts.ts) | Compares every `award` total over 100 M UYU with the official "Monto Total de la Compra" and rewrites `releases.amount` when the stored total is ≥ 5× the official one, at the release's own month BCU rate. When the page agrees with the feed, it reads the signed resolution ([lib/stated-total.ts](lib/stated-total.ts)): a total 100× smaller there wins. Stamps `amount.verifiedOverride`. Never touches `awards[]`. Incremental through `official_total_checks`. Runs before `refresh-analytics` with `--commit --limit=200`. |
| [sync-open-calls.ts](sync-open-calls.ts) | Hourly: projects `releases` → `open_calls`, adds the calls of the CND ([open-calls/cnd/](open-calls/cnd/)) , MEVIR ([open-calls/mevir/](open-calls/mevir/)) and Salto Grande ([open-calls/saltogrande/](open-calls/saltogrande/)), matches against `watches` → `notifications`, compares the saved calls with what their owner knows, dispatches email/push/telegram, runs bounded eager pliego AI summaries. |
| [backfill-open-calls.ts](backfill-open-calls.ts) | One-time day-1 backfill with alerts suppressed (`syncOpenCalls({ suppressAlerts: true })`). Idempotent. |
| [deadline-reminders.ts](deadline-reminders.ts) | Daily reminder email for `saved_calls` nearing their reception deadline. Writes `saved_calls.reminderSentAt` + `notifications`. |
| [alert-digest.ts](alert-digest.ts) | Thin wrapper: `dispatchAlerts({ frequency: 'daily' })` — one bundled email per daily-frequency user. |
| [weekly-newsletter.ts](weekly-newsletter.ts) | Monday publisher for the previous completed Uruguay week. Computes top plausible awards + objective anomaly totals, asks Gemini for a schema-constrained editorial reading, upserts the public issue, then drains an idempotent Resend/Web Push outbox. `--dry-run` writes and sends nothing. |
| [pliego-summary.ts](pliego-summary.ts) | Gemini pliego summaries cached on `open_calls.aiSummary`. Not on cron (sync-open-calls does a bounded eager pass). |
| [import-sice-catalog.ts](import-sice-catalog.ts) | Downloads ACCE `imp_catalogo.tgz`, parses Latin-1 SQL INSERTs → `sice_catalog` + `sice_rubro`. Self-skips on unchanged ETag/Last-Modified via `sice_import_state`. |
| [extract-acta-bidders.ts](extract-acta-bidders.ts) | **Who else bid.** Fetches `/Resoluciones/acta_<compraId>.pdf` for awarded COMPETITIVE calls, extracts its text and parses the offers it enumerates → `acta_bidders`. Serial, delayed, resumable: it stores every probed call, silent ones too, so a re-run never re-fetches. Una compra sin acta (404) queda con `published: false` y se reintenta a los 30 días. ~4% of actas enumerate — a per-CONTRACT fact, never an organism-level rate. |
| [load-udeco-sanctions.ts](load-udeco-sanctions.ts) | UDECO consumer-protection sanctions (1,482 rows, 1,103 firms, 2017-2024) → `udeco_sanctions`. The file is SEMICOLON-delimited and **LATIN-1** despite its UTF-8 headers. Upsert, never sweep. |
| [refresh-udeco-crossref.ts](refresh-udeco-crossref.ts) | Sanctioned firms × state suppliers → `udeco_supplier_stats`. The RUT join needs a 12-digit normalisation (`R/…`, `R/… `, `R…`, bare) that no index can serve — an exact `$in` misses 28% — so it lives here, not on a request path. |
| [load-jutep-omisos.ts](load-jutep-omisos.ts) | JUTEP roster of officials declared omisos on their sworn asset declaration (Ley 17.060) → `jutep_omisos`. **Upsert by (documento, fecha), never a swap** — JUTEP republishes cumulatively, so a vanished row is their correction, not our deletion. Resolves the free-text inciso label to a `buyer.id` prefix via [shared/jutep-incisos.ts](../../shared/jutep-incisos.ts) (99.7% of rows; only COLEGIO MEDICO is unresolved, correctly). |
| [load-dei.ts](load-dei.ts) | Loads the MIEM DEI industrial-registry CSV → `dei_companies`, upsert by RUT. The RUT join happens at read time in `app/server/utils/dei.ts`. |
| [refresh-exchange-rates.ts](refresh-exchange-rates.ts) | Upserts monthly BCU USD/EUR/UI averages into `exchange_rates` from api.cambio-uruguay.com. Never deletes months. |
| [seed-historical-rates.ts](seed-historical-rates.ts) | One-time `exchange_rates` backfill 2000-01…2022-11 via the BCU SOAP service. |
| [backfill-pliego-docs.ts](backfill-pliego-docs.ts) | One-off: HEAD-probes `/Pliegos/pliego_{compraId}.pdf` for active docs-empty `open_calls`. Resumable via `documentsProbedAt`. |
| [backfill-reiteracion-docs.ts](backfill-reiteracion-docs.ts) | One-off: probes `/Resoluciones/reiter_{compraId}.doc` for releases with an awardNotice but no reiteración. Resumable via `reiteracionProbedAt`. ~500k eligible — run bounded. |
| [fetch-reiteracion-docs.ts](fetch-reiteracion-docs.ts) | Downloads the reiteración document of every release that has one (~5.8k), extracts its text and parses the objection → `reiteracion_docs`. PDFs via `unpdf`, legacy `.doc` via `word-extractor` — reading a `.doc` as latin1 returns the embedded JPEG, not text. Paced at one request per second: it hits a state site. Resumable; `--refetch` re-downloads. Runs nightly at 04:20, 400 documents, newest first. A refused or dropped request is not stored, so the next night retries it. |
| [build-derived-casos.ts](build-derived-casos.ts) | Builds the `gasto-observado` case files from `reiteracion_docs` at four grains (organism, supplier, stated reason, single purchase) → `derived_casos` with `origin: 'reiteracion'`. Amounts come from `releases` through [lib/reiterated-amounts.ts](lib/reiterated-amounts.ts), never from the copy in `reiteracion_docs`. Runs daily at 05:10. Thresholds per grain; deletes by explicit slug list, never by `$ne` generation. |
| [build-tcr-casos.ts](build-tcr-casos.ts) | Builds the `tribunal-de-cuentas` case files from the resolutions already tied to a purchase → `derived_casos` with `origin: 'tcr'`. Quotes the VISTO and never claims the Court objected: the ruling itself is only in the scanned PDF. |
| [enrich-suppliers.ts](enrich-suppliers.ts) | Supplier category + one-line description (~97% free name rules, LLM only for the tail) → `supplier_enrichment`. Se publica a través de [`publishedCategory`](../../shared/utils/supplier-category.ts), nunca el campo crudo: 30 de 73 etiquetas de medio eran falsas. |
| [enrich-supplier-contacts.ts](enrich-supplier-contacts.ts) | Cold-email Phase A. Resolves emails, phones, address, hours, contact form and social profiles from DEI, the supplier site via Crawl4AI, web search, IMPO and Google Maps → `supplier_contacts`. Every channel keeps its evidence `sourceUrl`, and `enrichmentMethods` records the paths tried. Writes stay additive: a later run never erases a valid email. The crawler needs `CRAWL4AI_API_TOKEN`: it answers 401 without it, but `/health` still answers 200. The job reads a known page before each batch, and again when a request fails while it reads a supplier. If that page fails, it marks no supplier as read, retries every 5 minutes and alerts Sentry. Web search uses the Google service in `GOOGLE_SEARCH_URL`. Without that variable it uses DuckDuckGo and pauses one hour at a captcha. A search that did not finish stamps `webSearchBlockedAt`. The job retries those suppliers after 7 days if they have no website. Suppliers with awards, no website and a last review before 2026-12-26 are searched again with Google, highest spend first. `--backlog-per-day` caps them: the count of awarded suppliers reviewed in the UTC day must stay under it. Reviewing a supplier takes it off that list. Ten failures in a row of the search or of the judge stop the batch and pause two minutes: a restart of the search service lasts seconds. The job alerts Sentry and pauses one hour when the service did not answer since its previous stop, or when that stop is less than one hour old. Google hides some result links. The job uses the domain that the result shows. Do not ask Google for each link: on 2026-12-27 it answered the server with a verification page. Emails come only from the verified site, never from a third-party page. The primary email prefers the domain of the site over other addresses read on the page. Gemini does the first filter of the websites. Claude only confirms what Gemini accepts, and stops when 150 of the 600 daily calls are left. Without Claude the search stays unfinished. Both judges read what the supplier sold to the State. Two or more words of the name, whole in a `.uy` domain, skip the judge. A site that publishes one RUT, and it is not the supplier's, is refused. [enrich/rejected-sites.ts](enrich/rejected-sites.ts) holds the sites that a review refused: 9 % of the 1,282 sites accepted up to 2026-12-28 belonged to someone else. |
| [clean-foreign-contacts.ts](clean-foreign-contacts.ts) | Diario, 05:35. Aparta de cada ficha el sitio, el correo y el teléfono que son de otra empresa. La regla está en [enrich/ownership.ts](enrich/ownership.ts): el valor lo comparten empresas sin parentesco de nombre, y el dominio no se parece al nombre. Medido el 25-12-2026: 4.123 sitios y 9.588 correos en 28.760 fichas, 2,5 s. Lo apartado queda en `foreignContact`, sin publicar. Repetir la corrida no cambia nada. |
| [info-requests.ts](info-requests.ts) + [info-requests/](info-requests/) | Pedidos de información (Ley 18.381) por toda compra con un veredicto `no` o `uncertain`: 20 compras por carta y una carta por semana a cada organismo. **Envía correo en nombre del dueño.** Apagado sin `INFO_REQUESTS_ENABLED=true`. `run.ts` tiene los pasos: elige, avisa al dueño, espera 24 horas, vuelve a comprobar la compra y envía desde su buzón. Un corte durante el envío deja `uncertain`: nunca se reintenta solo. Antes de avisar y de enviar prueba un enlace firmado contra el sitio: `INFO_REQUESTS_LINK_SECRET` va igual en `.env` y `app/.env`. El deploy escribe los dos desde los secretos de GitHub ([sync-info-requests-env.mjs](../../scripts/sync-info-requests-env.mjs)). La variable `INFO_REQUESTS_ENABLED` del repo enciende y apaga. `gh workflow run deploy.yml -f probar_pedidos=true` despliega y manda la carta de prueba al dueño. La identidad del dueño vive sólo en `.env` y se agrega al enviar. Todos los días: `--select --send` a las 09:00. De lunes a viernes, además, `--send` cada hora hasta las 17:00. La carta sale sólo en día hábil. `--dry-run` muestra qué pediría. **`overdue.ts` publica una nota contra un organismo** si el plazo vence sin respuesta. Lee el Gmail del dueño ([owner-mailbox.ts](../services/owner-mailbox.ts)) cada día desde el envío, y otra vez al avisar y al publicar, con 24 horas entre las dos. Si encuentra un mensaje, o no encuentra la carta enviada, pregunta y no publica. La nota nombra sólo las compras `notable` (veredicto `no`, el doble del techo y $ 20.000 de exceso). **`replies.ts` integra la respuesta:** lee los mensajes que Gmail autenticó como del organismo, `reader.ts` los clasifica con IA y [reply.ts](../../shared/info-requests/reply.ts) descarta toda cita que no esté en el correo. Avisa al dueño y 24 horas hábiles después la cita pasa a la ficha y a `anomalies.officialReply`. Los datos personales se borran antes de la IA y antes de guardar. |
| [settle-donations.ts](settle-donations.ts) | Cada 15 minutos. Pregunta al proveedor por los aportes sin confirmar y cobra las órdenes de PayPal aprobadas. Sin credenciales termina sin abrir la base. |

### Libraries (subdirectories + pure top-level modules)

| Path | Purpose |
|---|---|
| [analytics-pipeline.ts](analytics-pipeline.ts) | **The money rule for all aggregates.** No imports, no I/O. `AWARD_MATCH`, `IMPLAUSIBLE_MATCH`, `MAX_PLAUSIBLE_RELEASE_UYU` (50e9, env `ANALYTICS_MAX_RELEASE_UYU`, analytics-pipeline.ts:47), `FX_SCALE`, `UNWOUND_ITEM_UYU`. |
| [anomaly-stats.ts](anomaly-stats.ts) | The estimator, **zero imports**: `weightedPercentile`, `weightedMedian`, `computeBaselineStats`, `modifiedZScore`, `scoreUnitPrice`, `severityRankFromAbsZ`, `confidenceFromZ` + every constant (`Z_FLAG_THRESHOLD=3.5`, `MIN_LOG_DEVIATION=ln 1.25`, `IQR_FENCE_K=3`, `RECURRING_PRICE_MIN_COUNT=3`, `MIN_BASELINE_N=10`, `ROBUST_MIN_N=30`, `MAX_REPORTED_Z=1000`, `DEVIATION_FROM_MODE_MIN_SHARE=0.55`). `capByExcess` limita la severidad por cuánto pasa el precio al p95: menos de 1,25× es baja, menos de 1,5× es media y menos de 2× es alta. Sin ese tope, un producto de precio muy parejo daba «crítica» con un 12 % de exceso. Change threshold/severity behaviour HERE. `ScoringContext.officialPrices` is the one PER-OBSERVATION input: it is date-dependent, so it cannot live on the baseline ([shared/timbre-values.ts](../../shared/timbre-values.ts)). |
| [lib/stated-total.ts](lib/stated-total.ts) | `statedTotal(text)`: the total a signed resolution states. It is the largest amount of the document and it needs a total label in front. UTE loads pesos into the quantity, and the official page repeats the error. |
| [lib/official-document.ts](lib/official-document.ts) | `officialDocumentText(buffer)`: text of a portal PDF or legacy `.doc`. The format comes from the content, not from the extension. |
| [lib/hand-read-totals.ts](lib/hand-read-totals.ts) | Totals a person read in the signed resolution, for purchases whose official page repeats the feed error and whose resolution is a scan. Also the yearly Casinos renewals that repeat a whole 180 or 200 month lease (`RENEWALS`): each counts 12 months. Casinos publishes new ones every January: add them by hand. Each row voids itself when the feed total changes. `correct-lumpsum-artifacts` applies them first. |
| [lib/lumpsum-candidates.ts](lib/lumpsum-candidates.ts) | `candidateMatchStage()`, `isLumpsumSuspect()` (adds the single-currency rule), `needsCheck()` (what was not compared yet), `isArtifactConfirmed()`, `LUMPSUM_DEFAULTS`. The docblock holds the measurement behind the ratio. |
| [lib/comprasestatales-reader.ts](lib/comprasestatales-reader.ts) | `createSiteReader()` + `SITE_USER_AGENT`. Usalo en todo job que baje archivos de comprasestatales.gub.uy: el sitio rechaza un user agent que enlaza a GitHub. Corta con error tras 10 rechazos seguidos. |
| [lib/comprasestatales-total.ts](lib/comprasestatales-total.ts) | Fetch (`fetchOfficialPage`, `detalleUrl`, `idCompraFromOcid`) + re-export of the pure parser, which lives in [shared/utils/comprasestatales-total.ts](../../shared/utils/comprasestatales-total.ts) (`parseUyNumber`, `parseOfficialTotal`) so the contract detail page shares it. The parser binds to the label's sibling `<li>` — the only defence against writing a wrong number as "verified". |
| [lib/bcu-historical-rates.ts](lib/bcu-historical-rates.ts) | BCU SOAP client: `BCU_CODES` ({usd:2225, eur:1111, ui:9800}), `buildCotizacionesEnvelope`, `parseCotizaciones`, `parseResponseStatus`, `monthlyAveragesByCurrency`, `fetchBcuRange`. Only seed-historical-rates.ts uses it. |
| [ai/gemini-client.ts](ai/gemini-client.ts) | Dependency-free Gemini v1beta `generateContent` with `responseSchema` structured output: `callGeminiStructured`, `estimateCostUsd`, `FLASH_LITE_PRICING`, `GeminiSchema`, `GeminiUsage`. Never reads `process.env` — the caller passes `apiKey`. |
| [ai/item-features.ts](ai/item-features.ts) | Scraper for the gov "Características" table + buy-object: `scrapeCompraFeatures`, `parseItemFeatures`, `parseBuyObject`, `compraIdFromOcid`, `llamadoUrl`, `adjudicacionUrl`, `ScrapedItem`. Deliberate duplicate of `app/server/api/contracts/[id]/features.get.ts`, because src/ cannot import Nuxt routes. |
| [open-calls/project.ts](open-calls/project.ts) | **Pure** (no DB/network): `projectOpenCall`, `deriveStatus`, `releaseKind`, `buildSearchText`, `enrichProjectionWithCatalog`. The latest tender-phase release wins; pliego documents are UNIONed across all of them. |
| [open-calls/sync.ts](open-calls/sync.ts) | Orchestrator `syncOpenCalls({ suppressAlerts, log })`: reads `releases` + `sice_catalog`, bulkWrites `open_calls`, runs the pliego probe. También reproyecta los llamados guardados sin final: la adjudicación llega con el plazo vencido. |
| [open-calls/cnd/](open-calls/cnd/) | Los llamados que la CND publica sólo en llamados.cnd.org.uy. `parse.ts` es **puro**: `parseCndList`, `parseCndCall`, `isPersonalHiring` (deja afuera los que buscan una persona para un puesto). `sync.ts`: `syncCndCalls()` lee las listas cada hora y una ficha si es nueva, si cambió el plazo o cada 6 horas. Después del primer guardado no lanza: una excepción perdería la alerta de lo ya guardado. Guarda `source: "cnd"` y `sourceUrl`, sin `ocid` ni `classificationSet`: una alerta por rubro no los encuentra, una por palabra sí. |
| [open-calls/mevir/](open-calls/mevir/) | Los llamados que MEVIR publica sólo en su sitio, que no contesta fuera de Uruguay. Un equipo de la casa corre [scripts/home-reader/mevir.mjs](../../scripts/home-reader/mevir.mjs) al minuto 10 y manda la lista y los archivos a `POST /api/internal/mevir`. `syncMevirCalls()` pasa la última lista (`mevir_readings`) a `open_calls`. `readMevirFiles()` saca el texto de los archivos (`mevir_files`), y el resumen con IA lee ese texto. Con una lista de más de 24 horas sólo cierra lo vencido, y `check:freshness` avisa. |
| [open-calls/saltogrande/](open-calls/saltogrande/) | Las licitaciones que Salto Grande publica sólo en su sitio. El plazo está en el PDF del aviso. Una circular lo puede cambiar, así que un llamado con circulares queda sin plazo y la ficha manda a leerlas. |
| [refresh-framework-agreements.ts](refresh-framework-agreements.ts) | Diario 07:40: lee en Compras Estatales la vigencia de cada convenio marco, llena `framework_agreements` y avisa por correo a quien lo sigue ([framework-agreements/](framework-agreements/)). El feed OCDS no trae la vigencia. Una ficha que no se pudo leer conserva sus datos anteriores. Un convenio que quedó sin efecto se borra. |
| [open-calls/backlog.ts](open-calls/backlog.ts) | `isAlertBacklog()`: un llamado que el feed no publica entra sin alerta si tiene más de 3 días. Lo usan `sync-open-calls` y los webhooks. |
| [open-calls/pliego-probe.ts](open-calls/pliego-probe.ts) | `pliegoUrl`, `probePliegoDoc`, `attachProbedPliegos`, plus the generic `mapLimit()` helper (see Conventions). |
| [releases/reiteracion-probe.ts](releases/reiteracion-probe.ts) | Same gap class for awards: `reiteracionUrl`, `probeReiteracionDoc`, `attachProbedReiteraciones`. **The live uploader imports it** (`src/uploaders/release-uploader-new.ts`) — a reverse dependency from src/ into src/jobs/. |
| [pliego/summarize.ts](pliego/summarize.ts) | `summarizeOpenCall()`: downloads all PDF/Word pliegos + later clarifications → full-text category coverage → model ladder → verified facts → `open_calls.aiSummary`. Scanned PDFs without a text layer go to `unreadableDocs` instead of blocking every readable source. Guardrail: user-facing deadlines always come from OCDS `tenderPeriod`, never from model guesses. |
| [matching/match.ts](matching/match.ts) | 3-line re-export of `shared/matching/match` so jobs and the Nitro dry-run endpoint share one matcher. Add no logic here. |
| [matching/run.ts](matching/run.ts) | `runMatching()`: evaluates newly-opened calls against watches, bulk-inserts one idempotent `alert` notification **per enabled channel**. Sends nothing. |
| [alerts/dispatch.ts](alerts/dispatch.ts) | Email dispatcher + the shared primitives every other dispatcher imports: `MAX_ATTEMPTS` (5), `EMAIL_CALL_SELECT`, `appBaseUrl`, `toEmailCall`, `unsubscribeUrl`, `listUnsubHeaders`, `dispatchAlerts`. |
| [alerts/dispatch-push.ts](alerts/dispatch-push.ts) | Web Push dispatcher (instant only). 404/410 deactivates the `push_subscriptions` row. |
| [alerts/dispatch-telegram.ts](alerts/dispatch-telegram.ts) | Telegram dispatcher (instant only). 403 (user blocked bot) deactivates the link on `users`. |
| [alerts/recipients.ts](alerts/recipients.ts) | `recipientChannels(userIds)`: los canales elegidos y conectados de cada persona. Lo usan los avisos de llamados nuevos y los de cambios. |
| [alerts/watch-saved-calls.ts](alerts/watch-saved-calls.ts) | `notifySavedCallChanges()`: compara cada llamado guardado con `saved_calls.seen` y encola avisos `change` (plazo, documentos, final). Guarda primero el aviso y después `seen`. Un plazo nuevo borra `reminderSentAt`. |
| [webhooks/run.ts](webhooks/run.ts) | One tick: `produceWebhookDeliveries()` then `dispatchWebhookDeliveries()`. |
| [webhooks/produce.ts](webhooks/produce.ts) | Rolling-window scan (`WEBHOOK_PRODUCE_WINDOW_MS`) over `open_calls`/`anomalies`/`releases` → one `webhook_deliveries` row per matching subscription, deduped by unique `dedupeKey`. |
| [webhooks/dispatch.ts](webhooks/dispatch.ts) | Drains the outbox with HMAC-signed POSTs; la entrega con menos intentos va primero; 2^attempts-minute backoff capped at 60min, `WEBHOOK_MAX_ATTEMPTS`, auto-disable after consecutive subscription failures. |
| [sice/untar.ts](sice/untar.ts) | `extractTgz()` — dependency-free gunzip + 512-byte tar header walk (no `tar` binary needed on Windows). |
| [sice/parse.ts](sice/parse.ts) | Quote-aware parser for ACCE's ANSI-SQL INSERT dumps: `parseInserts`, `parseFamilias`, `parseSubflias`, … Latin-1; `''` is an escaped quote; keyed by column name, not position. |
| [../../shared/utils/variants-rollup.ts](../../shared/utils/variants-rollup.ts) | **Pure** `rollupVariants()`: folds scraped características into a per-code distribution over a fixed AXES table; `key` axes decide `varies`. The product page imports it for its live sample, and `variantVerdict()` for its sentence. |
| [enrich/](enrich/) | Contact-enrichment library: [types.ts](enrich/types.ts) (`ContactResolver`), [hygiene.ts](enrich/hygiene.ts) (merge/pick + MX & DNS hygiene), [match-score.ts](enrich/match-score.ts) (deterministic, pure), [match-judge.ts](enrich/match-judge.ts) (Gemini judge), [rubros.ts](enrich/rubros.ts), [email-regex.ts](enrich/email-regex.ts), [backends.ts](enrich/backends.ts) (HTTP/search/Maps-proxy). |
| [enrich/resolvers/](enrich/resolvers/) | One resolver per source, selected by `--sources`: [dei.ts](enrich/resolvers/dei.ts), [website.ts](enrich/resolvers/website.ts), [web-search.ts](enrich/resolvers/web-search.ts), [impo.ts](enrich/resolvers/impo.ts), [google-maps.ts](enrich/resolvers/google-maps.ts) (goes through `MAPS_PROXY_URL` and REQUIRES the judge — findPlace alone returns junk). |
| [campaign/](campaign/) | Cold email: [enqueue.ts](campaign/enqueue.ts), [send.ts](campaign/send.ts) (throttled, warmup ramp, auto-pause kill-switch), [recipients.ts](campaign/recipients.ts), [suppression.ts](campaign/suppression.ts), [open-calls-count.ts](campaign/open-calls-count.ts), [unsubscribe-core.ts](campaign/unsubscribe-core.ts), [brevo-events.ts](campaign/brevo-events.ts) — the last two also serve live routes, see Gotchas. |

## How to run

```bash
# scheduler (spawns every job below as a child process)
npm run cronserver                 # dev, tsx
npm run cronserver:start           # npm run build (tsc) + pm2 start cronserver.config.js
curl http://localhost:3002/cron/status
curl -X POST http://localhost:3002/cron/analytics

# jobs WITH an npm script
npm run detect-anomalies -- --dry-run
npm run detect-anomalies -- --all            # or --year=2024 --since=ISO --ids=a,b --baselines-only --score-only
npm run detect-anomalies -- --classification=10233 --score-only   # repair ONE catalogue code (narrows only)
npm run score-anomalies-ai -- --limit=20 --rpm=18 --dry-run
npm run refresh-analytics -- --patterns      # or --dashboard
npm run refresh-product-analytics
npm run refresh-product-variants
npm run refresh-organism-groups
npm run refresh-dept-indicators
npm run refresh-integrity-signals -- --dry-run    # or --months=60
npm run refresh-spending-trend
npm run cross-provider-anomalies
npm run reconcile-amendments -- --dry-run --since-days=10
npm run sync-open-calls
npm run backfill-open-calls
npm run deadline-reminders
npm run alert-digest
npm run weekly-newsletter -- --dry-run
npm run webhooks
npm run pliego-summary -- --eager
npm run import-sice-catalog -- --force
npm run load-dei -- --dry-run
npm run load-jutep-omisos -- --dry-run
npm run load-udeco-sanctions -- --dry-run
npm run refresh-udeco-crossref -- --dry-run
npm run extract-acta-bidders -- --limit=200 --dry-run   # or --ocid=ocds-yfs5dr-1311173 --force

# jobs WITHOUT an npm script (npx tsx only)
npx tsx src/jobs/correct-lumpsum-artifacts.ts --limit=50          # dry by default; add --commit
npx tsx src/jobs/correct-lumpsum-artifacts.ts --release=adjudicacion-53193 --force --commit
npx tsx src/jobs/refresh-exchange-rates.ts
npx tsx src/jobs/seed-historical-rates.ts --commit --from=2004 --to=2006
npx tsx src/jobs/backfill-pliego-docs.ts --limit 500 --concurrency 8
npx tsx src/jobs/backfill-reiteracion-docs.ts --limit 2000 --concurrency 8
npx tsx src/jobs/enrich-suppliers.ts --dry-run
npx tsx src/jobs/enrich-supplier-contacts.ts --limit=100 --dry-run
npx tsx src/jobs/campaign/enqueue.ts --campaign=promo1
npx tsx src/jobs/campaign/send.ts --campaign=promo1 --dry-run

# verification (there is NO test runner in this repo)
npx tsx tests/unit/test-anomaly-stats.ts; echo $?
npx tsx tests/unit/test-lumpsum-artifacts.ts
npx tsc --noEmit                    # targeted root typecheck
npm run lint                        # eslint src --ext .ts
```

Cron schedule (all `America/Montevideo`, defined in [`src/cronserver.ts`](../cronserver.ts) `setupCronJob`):

| Expr | Work |
|---|---|
| `5 * * * *` | in-process ingest → `jobs/reconcile-award-amendments --since-days=10` → organism-groups **only if** `corrected>0` |
| `20 * * * *` | `jobs/sync-open-calls` |
| `*/2 * * * *` | `jobs/webhooks/run` |
| `30 */6 * * *` | `jobs/refresh-exchange-rates` → `jobs/refresh-analytics` → `populate-filters` → `jobs/refresh-product-analytics` |
| `15 4 * * *` | `jobs/detect-anomalies` → unlimited high/critical AI lane → bounded recent all-severity lane |
| `50 * * * *` | bounded `jobs/score-anomalies-ai --min-rank=1 --limit=$AI_TRIAGE_BATCH_LIMIT` retry/backfill, newest source date first |
| `0 5 * * *` / `0 6 * * *` / `0 8 * * *` | `jobs/deadline-reminders` / `jobs/cross-provider-anomalies` / `jobs/alert-digest` |
| `15 9 * * 1` | `jobs/weekly-newsletter` for the previous completed Uruguay week |
| `0 2 * * 0` / `0 7 * * 0` | weekly reconcileNonFinalReleases → full `jobs/reconcile-award-amendments` / `jobs/refresh-product-variants` |
| `40 6 * * 1` | `jobs/load-udeco-sanctions` → `jobs/refresh-udeco-crossref` — weekly, small, and the cross-ref reads what the loader just wrote |
| `20 3 * * *` | `jobs/extract-acta-bidders --limit=400` — bounded on purpose; the backlog drains over nights instead of grinding the gov site |
| `15 6 * * 1` | `jobs/load-jutep-omisos` — weekly; JUTEP republishes a few times a year, the load is a 5s upsert |
| `30 5 * * *` | `jobs/refresh-integrity-signals` — after the 04:15 detector, because it reads the anomalies its AI lane triages |
| `0 3 * * 1` / `0 3 * * 0` / `30 3 * * 0` / `0 4 * * *` | `jobs/import-sice-catalog` / `jobs/refresh-organism-groups` / `jobs/refresh-dept-indicators` / `jobs/refresh-spending-trend` |

## Conventions

- **Entrypoint shape.** `#!/usr/bin/env tsx` + a docblock stating WHY, then `main()`, then either `if (require.main === module) { … }` (12 files, e.g. refresh-analytics.ts, detect-anomalies.ts, score-anomalies-ai.ts, correct-lumpsum-artifacts.ts) or a bare top-level `main()` call (sync-open-calls.ts, alert-digest.ts, load-dei.ts). **Only the `require.main` form is importable as a library**: reconcile-award-amendments.ts:70 does `import { rescoreReleaseIds } from "./detect-anomalies"`, and the guard is what makes it work.
- **Compute-then-swap, never delete-then-compute.** `swapCollection` (refresh-analytics.ts:600) refuses to swap when 0 documents were computed. import-sice-catalog / refresh-product-analytics / cross-provider-anomalies / refresh-product-variants use the other variant: write the new `dataVersion`, then `deleteMany({ dataVersion: { $ne: current } })`.
- **All money aggregation imports from [analytics-pipeline.ts](analytics-pipeline.ts).** Use `amount.primaryAmount` for release-level sums and `FX_SCALE`/`UNWOUND_ITEM_UYU` per item. Never `$sum: '$awards.items.unit.value.amount'`.
- **Mongo 4.4 standalone constraints** (detect-anomalies.ts:23-30): no `$percentile`/`$median`/`$sortArray`/`$topN`, no transactions, hard 100MB per-stage limit, no `allowDiskUseByDefault`. Every aggregate passes `.allowDiskUse(true)` (9 call sites across `src/jobs/*.ts`) and streams via `.cursor()`. `$push` is banned — it does not spill to disk.
- **Raise the socket timeout BEFORE connecting**: `if (!process.env.MONGO_SOCKET_TIMEOUT_MS) process.env.MONGO_SOCKET_TIMEOUT_MS = String(30*60*1000)` — done in detect-anomalies.ts:891, refresh-analytics.ts:646, score-anomalies-ai.ts:698, refresh-product-analytics.ts:333, cross-provider-anomalies.ts:349, refresh-organism-groups.ts:41, refresh-dept-indicators.ts:36. The shared default is 45s and kills a legitimately-working aggregation.
- **Canonical units.** Baseline/scoring keys always go through `canonicalUnit()` / `canonicalUnitExpr()` from `shared/utils/units`, server-side in the pipeline so grouping stays streaming. `anomalies.metadata.itemUnit.name` is therefore canonical (lowercased) while raw award items are not: match case-insensitively (`findTargetItemIndex`, score-anomalies-ai.ts:309).
- **Machine-readable summary lines** when the scheduler needs to react: reconcile-award-amendments.ts:470 prints `RECONCILE_SUMMARY corrected=… skipped=… removedUYU=… basesChecked=…`, parsed at cronserver.ts:191.
- **Pure/testable split is deliberate.** [anomaly-stats.ts](anomaly-stats.ts), [analytics-pipeline.ts](analytics-pipeline.ts), [open-calls/project.ts](open-calls/project.ts), [variants-rollup.ts](../../shared/utils/variants-rollup.ts), [enrich/match-score.ts](enrich/match-score.ts) have no I/O imports. Put new statistics/merge logic there, not in the entrypoint, and export it so `tests/unit/` can import it.
- **Any write to stored money must record an audit override** as ONE complete `$set`: `amount.verifiedOverride { source, sourceUrl, officialTotal, officialCurrency, rateMonth, previousPrimaryAmount, previousComputedTotal, verifiedAt, reason }` (correct-lumpsum-artifacts.ts). A partial write permanently masks the release from recomputation. Every job writing `release.amount` must first call `hasVerifiedOverride()` from `shared/utils/verified-override` and skip.
- **Gemini prompts are Spanish, inline in the job**, always with a structured `responseSchema` (never free chat). Verdicts are ADVISORY — they never delete a statistical flag.
- **Concurrency helpers are local, not a dependency**: `runPool()` (score-anomalies-ai.ts:647), `mapLimit()` (open-calls/pliego-probe.ts:60).
- **Non-fatal tail jobs**: exchange-rates, product-analytics and AI triage record their own failures, so a network/Gemini hiccup never marks the primary job failed. Anomaly AI has its own health state and hourly retry lane.

## Gotchas

- **Search [detect-anomalies.ts](detect-anomalies.ts) with `Read` or `grep -a`.** It carries a literal NUL byte at byte offset 10106 (line 246), inside `].join("\0")` in `anomalyContentVersion`. ripgrep/grep classify the file as binary, so the Grep tool and `grep -rn` return only "Binary file … matches". Biggest time-waster in this subsystem.
- **Re-check every fetched doc with `isLumpsumSuspect()` before you act on it.** `candidateMatchStage()` cannot express the single-currency rule: the official page publishes one total per currency, so a purchase that mixes them has no single replacement.
- **Lump-sum correction deliberately excludes amendment-tagged releases** (`awardUpdate`/`awardCancellation`) — a known uncorrected example is `ajuste_adjudicacion-28580` at ~10.85e9 UYU. `--force` is refused without `--release=<id>`.
- **Some inflated totals cannot be corrected: the official page repeats the error.** Example: `adjudicacion-1074933`, 150 bottles of tramadol at 37 M each. Those stay as published; `MAX_PLAUSIBLE_RELEASE_UYU` keeps the ones over 50.000 M out of the aggregates.
- **Prices fixed by law are not scored statistically.** Classification `10233` (TIMBRE PROFESIONAL) is a menu of nine denominations set by decree and raised EVERY SEMESTER, all pooled under one catalogue code. `scoreUnitPrice` takes that semester's legal menu from [shared/timbre-values.ts](../../shared/timbre-values.ts) and never flags an exact match. An off-menu timbre price gets the legal menu as its `expectedRange` plus `metadata.officialTariff`, instead of the meaningless `p25..p95` (`140..170` for an item whose legal price reaches 16 870). Without it, every January's new schedule flagged `critical` until each value had been bought three times: `RECURRING_PRICE_MIN_COUNT` is date-blind, cannot fix that, and also suppresses a stale value in a later year. **Update the table manually twice a year**; [tests/unit/test-timbre-values.ts](../../tests/unit/test-timbre-values.ts) hard-fails once the current semester is missing. Every other catalogue code containing the word "timbre" is a DOORBELL and must stay out.
- **`--classification=<id>` narrows, it never widens.** It intersects with the date scope and does NOT relax the default trailing 24 months. Dropping the date bound made a dry run emit 558 findings where 178 existed; the extra ~380 were 2005-2023 flags in unrelated classifications that merely shared a release with the targeted code. Use `--classification=<id> --all` when the whole history really is wanted.
- **Two different things are called `dataVersion` in detect-anomalies.ts.** `anomalies.dataVersion` is CONTENT-derived (detect-anomalies.ts:231/:735) and gates the incremental AI triage — never fold baseline bounds/severity/zScore into that hash, or the nightly triage re-charges the whole corpus. The detector instance ALSO has a run-scoped `this.dataVersion = v${ts}` (detect-anomalies.ts:290), used only for the `item_price_baselines` swap.
- **`reconcile()` uses `{$and: [scopeFilter, {id: {$in: batch}}]}`, not object spread** (detect-anomalies.ts:866). Spreading lets the batch's `id` overwrite a targeted rescore's `id`, unbounding the delete to every non-reproduced anomaly in the DB.
- **`normalizeVerdict()` (score-anomalies-ai.ts:604)** enforces `explainable==='no'` ⇔ `category==='sin-explicacion'`; a contradiction resolves to `uncertain`, never a clean `yes`. Every downstream "unexplained" consumer (cross-provider-anomalies.ts, refresh-product-variants.ts, `/analytics/unexplained`) depends on that invariant.
- **`itemNro()` (score-anomalies-ai.ts:260)** parses the LEADING integer of an award item id, because the id is a plain int in some extraction batches and `"<nro>-<sub>"` in others. A plain numeric cast silently dropped características for ~29% of triaged anomalies. `--rescore-featureless` (score-anomalies-ai.ts:223) repairs the verdicts made blind.
- **A triage run with 0 successful verdicts does not overwrite `data/anomaly-ai-verdicts/latest.json`** (score-anomalies-ai.ts:1035) — a 429-storm cannot destroy a previous good dump.
- **La escalera de modelos arranca en Claude (servidor 104), después Gemini, después Groq.** El escalón Claude sólo existe si `CLAUDE_AGENT_API_KEY` está en `.env`. Su cuota es de 200 llamadas por día, así que una tanda larga lo agota y sigue con Gemini. Los jobs que llamaban a Gemini de forma directa ahora usan `callStructured` de [shared/ai/structured.ts](../../shared/ai/structured.ts). El OCR de pliegos queda en Gemini: manda el PDF binario y el agente recibe texto.
- **Anomaly AI uses the shared Claude → Gemini → Groq model ladder** with streaming, a 45s inactivity timeout per model and a 180s overall budget per flag. A stuck model falls through instead of retrying the same timeout forever; a whole-ladder failure stays pending for the hourly retry lane.
- **Pass `--rpm` when you run the AI triage by hand.** It defaults to unthrottled, and a free key 429-storms; the cronserver always passes `--rpm=${AI_TRIAGE_RPM || 18}` (cronserver.ts:1016) because the Gemini free tier is 20 RPM.
- **`releases.buyer.id` tiene índice con monto, año y fecha, pero agrupar a TODOS los organismos recorre la colección entera.** `refresh-dept-indicators` y `refresh-organism-groups` lo hacen a propósito, cada semana, con `allowDiskUse`. Agrupá por id y no por nombre: ocho ministerios comparten nombre.
- **[refresh-product-variants.ts:34](refresh-product-variants.ts) imports `../../app/server/utils/query`** — a job reaching into the Nuxt app tree. Moving or renaming that file breaks the job, and a root `tsc` sees it. [ai/item-features.ts](ai/item-features.ts) crosses the same boundary by copy: keep it in sync with `app/server/api/contracts/[id]/features.get.ts`.
- **The cronserver's mutual-exclusion guard `busyWith()` (cronserver.ts:121) covers only ingest / reconcile / analytics / anomalies.** Every other job uses its own boolean and can run concurrently. These are in-process booleans, not durable locks — a pm2 restart forgets them while an orphan child keeps running.
- **`runJobProcess` takes a path relative to `src/` WITHOUT extension** (cronserver.ts:141-148) and picks `npx tsx` vs `process.execPath --max-old-space-size=2048` by whether `__filename` ends in `.ts`. A typo fails only at spawn time, as a non-zero exit. After you add a job, verify that `npm run build` emits it to `dist/src/jobs/` — testing under tsx alone proves nothing.
- **The cron server only nudges `organism_group_stats` after a reconcile that actually corrected something** (cronserver.ts:190-191). `dept_indicators` has no such nudge, so a correction to an Intendencia award can sit uncorrected there until the 1st of the month.
- **`MAX_ANOMALIES = 50_000`** (detect-anomalies.ts:70) keeps the worst findings (sorted by severity desc) and logs loudly when hit (:643) — a safety cap, not a correctness bound.
- **Two campaign library files change live HTTP behaviour**: `app/server/api/campaign/*` imports [campaign/unsubscribe-core.ts](campaign/unsubscribe-core.ts) and [campaign/brevo-events.ts](campaign/brevo-events.ts) directly.
- **No test *framework* (no vitest/jest), no CI test step.** Tests are standalone tsx assertion scripts under `tests/unit/`; run one directly or all via `npm test` (= `node scripts/run-tests.mjs unit`). Also verify with targeted `npx tsc --noEmit` and the `--dry-run` flags (detect-anomalies, score-anomalies-ai, correct-lumpsum-artifacts, reconcile-award-amendments, load-dei, campaign/send).
- **`shared/config.ts` calls `dotenv.config({ override: true })`** — the root `.env` WINS over shell env vars. `MONGODB_URI=… npx tsx src/jobs/<x>.ts` does NOT do what it looks like for anything importing a shared model. Edit `.env` instead.

## Environment

| Var | Effect |
|---|---|
| `MONGODB_URI` | Mongo connection (via `shared/config.ts`). |
| `MONGO_SOCKET_TIMEOUT_MS` | Idle socket timeout; jobs self-set it before connecting. |
| `GEMINI_API_KEY` / `GOOGLE_API_KEY` | Gemini for anomaly triage, pliego summaries, supplier enrichment, the Maps match-judge. |
| `NEWSLETTER_GEMINI_MODEL` | Optional weekly editorial model override; defaults to `gemini-2.5-flash`. |
| `AI_TRIAGE_RPM` | Throttle passed as `--rpm` by the cronserver (default 18; free tier is 20 RPM). |
| `AI_TRIAGE_BATCH_LIMIT` | Hourly all-severity recent/retry queue size (default 60). |
| `ANALYTICS_MAX_RELEASE_UYU` | Plausibility ceiling for aggregates, default 50e9; 0 disables (analytics-pipeline.ts:47-48). |
| `MAX_PLAUSIBLE_RELEASE_UYU`, `LUMPSUM_SUSPECT_MIN_UYU` (1e8), `LUMPSUM_RATIO_MIN` (5) | Ceiling of the aggregates; floor and ratio of the lump-sum correction (lumpsum-candidates.ts). |
| `PROVIDER_OVERPRICE_CEILING_UYU` (1e8), `PROVIDER_OVERPRICE_CEILING_OTHER` (2.5e6), `PROVIDER_OVERPRICE_UYU_TODAY_CEILING` (1.5e8) | Overprice clamps (cross-provider-anomalies.ts:64-75). |
| `PV_ONLY_CODE`, `PV_MAX_CODES`, `PV_MAX_CONTRACTS_PER_CODE` (300) | Scope knobs for refresh-product-variants (refresh-product-variants.ts:37-39); a partial run skips the swap cleanup. |
| `PLIEGO_PROBE_MAX_PER_SYNC`, `PLIEGO_EAGER_LIMIT`, `SYNC_EAGER_SUMMARY_LIMIT`, `PLIEGO_AI_MODEL` | Pliego probe + summary budget and model. |
| `WEBHOOK_PRODUCE_WINDOW_MS`, `WEBHOOK_DISPATCH_BATCH`, `WEBHOOK_MAX_ATTEMPTS` | Webhook producer window, drain batch, retry ceiling. |
| `APP_BASE_URL` | Link base in alert/reminder emails and push/telegram cards. |
| `RESEND_API_KEY`, `ALERTS_FROM_EMAIL`, `ALERTS_REPLY_TO` | Transactional email; absent ⇒ NoopMailer. |
| `TELEGRAM_BOT_TOKEN`, `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY`/`VAPID_SUBJECT` | Telegram / Web Push transports; absent ⇒ logged no-op. |
| `MAPS_PROXY_URL` | Google Maps proxy for the google-maps contact resolver. |
| `COLD_SMTP_*`, `CAMPAIGN_TOKEN_SALT`, `CAMPAIGN_SENDER_IDENTITY`, `CAMPAIGN_UNSUB_MAILTO` | Cold-email campaign transport + identity (deliberately NOT Resend). |

## Related

- [`../context.md`](../context.md) — `src/` ingestion layer + the cronserver that schedules everything here.
- [`../../shared/context.md`](../../shared/context.md) — models, connection singleton, `verified-override`, `units`, `real-value`, matcher.
- [`../../app/server/context.md`](../../app/server/context.md) — the Nitro routes that READ the collections these jobs write.
- [`../../scripts/context.md`](../../scripts/context.md) — `ensure-indexes.ts` (the only thing that actually builds indexes; `autoIndex` is off), deploy, one-off ops.
- Root repo guide: [`../../CLAUDE.md`](../../CLAUDE.md).

## parlamento/refresh-sessions.ts — las sesiones del Parlamento en lenguaje llano

Descubre las sesiones nuevas en los canales oficiales de las dos cámaras, baja los
subtítulos AUTOMÁTICOS con `yt-dlp` y arma un resumen por sesión.

**Necesita `yt-dlp` en el PATH** (o `PARL_YTDLP`). Es lo único que sabe firmar el pedido
de `timedtext`: la API de YouTube no sirve —`captions.download` pide OAuth del dueño del
canal— y el `baseUrl` del player devuelve 200 con cero bytes.

Una sesión de seis horas son ~32.000 palabras, ~25 llamadas al modelo para el resumen, ~6
para las votaciones y una por tema para las cifras. El cron corre con `--limit=3` a las
06:40 y a las 18:40. `--enrich` recalcula votaciones y cifras de sesiones ya resumidas sin
tocar la prosa. La cola
es «lo que no tiene resumen, lo menos intentado y lo más nuevo primero», y `shared/parlamento/queue.ts` dice a
cuál le toca: doce intentos seguidos y después uno por semana. `--limit` cuenta resúmenes;
un video que YouTube todavía no subtituló no gasta lugar.

Las reglas de publicación viven en `shared/parlamento/summary.ts`, no acá: el minuto de
cada tema lo calcula el código desde el bloque de transcripción (al modelo nunca se le
pide un timestamp), el portón tira lo que opina, saca la oración que trae una cifra que
el subtitulado pudo inventar, y descarta el tema repetido.

### Las votaciones

`shared/parlamento/votes.ts` saca de la transcripción el recuento que canta la
presidencia: «votamos la moción. 26 en 27». Ese par se valida solo —los votos a favor no
pasan a los presentes, y los presentes no pasan las bancas de la cámara (31, 99, 130)—,
así que la basura del tipo «8 en 202», que es un número de ley leído en voz alta, no
entra. De ahí salen el resultado y el tipo de mayoría, calculados, no pedidos al modelo.

**El asunto y el tema son DOS llamadas separadas, y tiene que seguir siendo así.** La
primera versión hacía las dos cosas en una llamada, con la lista de temas a la vista: el
modelo copiaba el título del tema como asunto de la votación y seis votaciones distintas
quedaban con el mismo nombre. Ahora `labelVotes` ve el fragmento y no los temas, y
`mapVotesToTopics` ve los temas y el asunto ya escrito.

**El largo del contexto no es el mismo para las dos.** `labelVotes` recorta a 320
caracteres: con el contexto entero clasificó como votación «general» la licencia de una
senadora, porque leyó el debate anterior en vez de la fórmula. `mapVotesToTopics` lo
recibe entero (900), porque «lo votamos en general» sólo se reconoce por lo que se estaba
leyendo medio minuto antes.

**Una votación no se ata a un tema por el reloj.** El resumen cuenta ocho temas de seis
horas, así que el tema en curso casi nunca es el que se vota. Atar por cercanía le colgó
al proyecto de horas escolares dos votaciones de un plan de ciencia y tecnología. Sin
evidencia, la votación sale en la lista de la sesión y en ningún tema.

### Las cifras

`shared/parlamento/figures.ts` es una pasada aparte, y aparte tiene que quedarse. Al
resumen se le PROHÍBEN las cifras, porque el subtitulado escucha «cuatro» donde dice
«catorce»; esa prohibición no se toca y la prosa del tema sigue sin números. Después, el
modelo lista las cifras del tramo de cada tema, y **el código busca los dígitos en la
transcripción de ese tramo**. La cifra que no suena, no se guarda. La que suena viaja con
el segundo donde suena, y la ficha lo publica como enlace al video.

Eso verifica que la MÁQUINA QUE ESCUCHÓ escribió ese número. No verifica que el
legislador lo dijo. Por eso la cifra sale igual con su aviso.

**La escala va pegada al número o el cruce es falso.** «160 millones» y el «artículo 160»
comparten dígitos. `findFigureEvidence` exige que la palabra de escala esté a 40
caracteres del número.

**El modelo devuelve la mecánica de la sesión como si fuera un dato**, con la instrucción
de ignorarla puesta: la primera corrida trajo «12 en 13 votos se votó el envío de la
exposición escrita». `isProceduralFigure` tira el recuento, el número de resolución, la
fecha escrita y el número de artículo. Bajó de 17 cifras a 10 en la sesión de prueba, y
las 10 son datos del país.

### Por qué el atraso no bajaba

Dos guardas, las dos de agosto de 2026:

- **El feed Atom contesta 404 cuatro de cada cinco veces.** Medido desde dos IPs el
  20/08. Había un solo pedido sin reintento, así que descubrir fallaba casi todos los
  días, en silencio. Ahora hay seis intentos y, si igual no contesta, `ytdlpVideos` lee la
  lista de subidas (`UU…`) con `yt-dlp`. La pestaña `/videos` del canal NO sirve: no viene
  ordenada de la más nueva a la más vieja.
- **Un video sin pista de subtítulos se come un cupo de cada corrida.** Dos de julio
  congelaban el atraso entero. `transcriptAttempts` los saca de la cola a los doce
  intentos, que son seis días. El techo es alto porque YouTube tarda: los dos videos de
  la sesión del 19/08/2026 seguían sin pista al otro día.

## check-tender-services.ts — el control diario de /comparativa

Corre 06:25. Abre el sitio de cada servicio de `app/data/comparativa-alertas.ts` y compara los
precios de `priceCheck` con el texto de la página. Después busca servicios nuevos en Google, y
`callStructured` juzga hasta 15 sitios desconocidos por corrida. Escribe `tender_services`.

**El job no escribe fichas.** Un precio que cambió produce un aviso en la página. La ficha se
corrige a mano. Un servicio nuevo aparece como «detectado» sólo si su frase está textual en
su sitio (`acceptFound`, [shared/tender-services.ts](../../shared/tender-services.ts)).

- Un precio que no se pudo leer deja el último resultado. Sólo un 404 dice que la página de precios se mudó.
- Un sitio pasa a «no responde» después de `DOWN_AFTER` controles fallidos seguidos.
- Para descartar un sitio detectado, agregá su dominio a `DISMISSED_HOSTS`.
- Prueba sin escribir: `npm run check-tender-services -- --dry-run --skip-discovery`.

## submit-indexnow.ts — las páginas nuevas, avisadas a Bing

Corre 09:40. Junta lo que entró en 25 horas: la nota del día, los llamados, los proveedores que ganaron
y las compras. Lo manda en un pedido a IndexNow. Sólo lee la base.

- Sin `--send` cuenta y no avisa.
- La clave es pública y vive en dos lugares que tienen que coincidir: [lib/indexnow.ts](lib/indexnow.ts) y `app/public/<clave>.txt`.
- «Nuevo» es la hora del `_id`. La fecha de una compra puede ser de meses antes.

## refresh-youtube-channels.ts — las cifras del directorio de canales

Remide lo que envejece de `/canales-youtube`: suscriptores, videos, vistas, último video
y la muestra de títulos con la que se calcula cuánto habla cada canal de gasto y política.
Escribe `youtube_channel_stats`; la página la prefiere y cae al módulo curado cuando falta.

**Lo que NO hace: recalcular la prueba de identidad.** Quién entra al directorio, y con
qué prueba, vive en `app/data/canales-youtube.ts` y lo decide una persona. Si YouTube deja
de publicar «Uruguay» para un canal que entró por esa prueba, el job lo avisa en el log.

Con `YOUTUBE_API_KEY` usa `channels.list` (50 canales por llamada, 1 unidad de cuota, sin
redondeo). Sin la key lee la ficha pública.

**El feed Atom devuelve 404 intermitente** con user-agent de navegador y cuando la IP viene
pidiendo mucho. Por eso: user-agent propio, un reintento, los tres pedidos por canal EN
SERIE, y si aun así no responde se conserva la fecha anterior. Un 404 no puede convertir un
canal activo en uno abandonado.

Cron 05:50.
