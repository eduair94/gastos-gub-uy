# app/server/ — Nitro API

The Nuxt/Nitro HTTP layer. It holds 85 file-routed routes under [api/](api/). Each route reads MongoDB through mongoose models re-exported from repo-root `shared/models`. There is no service or controller layer: each route file owns its own query, validation and response shape.

Three audiences share the layer:

- the Nuxt SSR/CSR frontend, on session-cookie auth;
- the signed-in account area: watches, saved calls, notifications, API keys;
- the public developer platform: `/api/v1/*` cursor feeds and webhooks, `gk_live_` API keys, OpenAPI at `/openapi.json`, Scalar at `/docs`.

## Map

| Path | Purpose |
|---|---|
| [middleware/0.canonicalHost.ts](middleware/0.canonicalHost.ts) + [utils/canonical-host.ts](utils/canonical-host.ts) | Runs first. A request whose `Host` is an alias (`conlatuya.checkleaked.com`) gets a permanent redirect to the same path+query on `https://conlatuya.checkleaked.cc` (301 for GET/HEAD, 308 otherwise), before any limiter or SSR slot. Reads `Host` only, never `X-Forwarded-Host` (client-written; a cached redirect under a .cc URL would loop the site). Deploy health check hits 127.0.0.1, untouched. |
| [middleware/apiAuth.ts](middleware/apiAuth.ts) | #1 alphabetically. `Authorization: Bearer gk_live_…` / `x-api-key` → `event.context.apiKey` + `.user`. |
| [middleware/auth.ts](middleware/auth.ts) | #2. Firebase `__session` cookie → `event.context.user` (lean doc) or `null`. Never throws. |
| [middleware/rateLimit.ts](middleware/rateLimit.ts) | #3. Fixed-window limiters for `/api/*` only: anon 60/min, `/api/search` 30/min, exports 5/min, keyed read 600/min, keyed write 120/min. |
| [../nuxt.config.ts](../nuxt.config.ts) `routeRules` / `nitro.storage` | Nitro SWR response cache over the public GET routes listed there. Production mounts `apiCache` on loopback Redis (24h storage TTL); dev uses memory. |
| [utils/heavy-export.ts](utils/heavy-export.ts) | Per-worker export slot, plus bounded CSV/JSON/vCard and ExcelJS streaming writers. See [Gotchas](#gotchas). |
| [routes/openapi.json.get.ts](routes/openapi.json.get.ts) | `GET /openapi.json`, CORS `*`. |
| [routes/docs.get.ts](routes/docs.get.ts) | `GET /docs` Scalar reference. Scalar is pinned to CDN `@scalar/api-reference@1.62.9` (`docs.get.ts:109`). It carries its OWN inline gtag block (`docs.get.ts:39-55`), because Nuxt plugins do not run on Nitro routes. |
| [routes/rss/anomalies.xml.get.ts](routes/rss/anomalies.xml.get.ts) + [utils/anomaly-rss.ts](utils/anomaly-rss.ts) | Public `GET /rss/anomalies.xml`. It sorts by source procurement date, newest first, through an indexed `releases.id` lookup. It takes the same severity/AI/category/rubro/buyer/supplier/product/year filters as the human list. Redis-SWR cached. |
| [api/contracts/index.get.ts](api/contracts/index.get.ts) | Contract explorer AND the shared filter compiler. It exports `ContractFilters`, `buildContractFilters()` (:96) and `toMatchDocument()` (:265). |
| [api/contracts/](api/contracts/) | `[id].get.ts`, `stats.get.ts`, `filters.get.ts`, `[id]/features.get.ts`, `item-features/batch.post.ts` (live gov HTML scrape; `MAX_ITEMS=25`, `CONCURRENCY=5`, `BUDGET_MS=12000`). `[id]` also attaches `bidders` — who else offered — from `acta_bidders`. Only ~4% of contracts carry it, because the OCDS feed never does (see shared/acta-bidders.ts). A miss is null; never render it as "no competition". |
| [api/suppliers/](api/suppliers/) | `index.get.ts` (paging + DEI filters, `attachEnrichment`/`attachDei`), `[id].get.ts`, `autocomplete.get.ts`, `dei-map.get.ts`. |
| [api/buyers/](api/buyers/) | `index.get.ts`, `[id].get.ts` — the one read route with NO `success` envelope. It returns the buyer object at top level. |
| [api/analytics/](api/analytics/) | `anomalies.get.ts` (the `sourceDate` sort joins indexed `releases.id` before pagination; other sorts batch-enrich their visible rows), `anomalies/{[id],facets,stats,load-error-stats}`, `anomalies/[id]/feedback.{post,delete}`, `category-distribution`, `top-buyers`, `top-suppliers`, `supplier-types`, `products(.get + [code])`, `provider-anomalies`, `organism-groups`, `intendencias`, `party-comparison`, `spending-trend` (25 precomputed year docs, whole series in one response), `dei-signals`, `omisos`, `sanciones`, `integrity-signals`. **`omisos`** serves the JUTEP roster and MASKS the cédula on the way out: the source is public, but full identity documents do not belong on a high-traffic page. **`sanciones`** lists proveedores del Estado sancionados por Defensa del Consumidor; cada firma de la página trae sus sanciones individuales — fecha, tipo, motivo, monto — en UN `$in` sobre `udeco_sanctions`, no una consulta por fila. It reads the precomputed cross-reference, because the RUT join needs a 12-digit normalisation that no index serves. **`integrity-signals`** returns señales de gestión, one precomputed doc per `buyer.id`, on a plain indexed find; the measurements behind it are COLLSCANs and live in `refresh-integrity-signals`. Its `signal`/`level` filter uses `$elemMatch`, so both conditions must hold on the SAME array entry. |
| [api/open-calls/](api/open-calls/) | `index.get.ts`, `[compraId].get.ts`, `[compraId]/{summary,benchmarks,estimate}.get.ts`. |
| [api/v1/](api/v1/) | Public platform: `tenders/changes`, `anomalies/changes`, `awards/changes` (cursor feeds) + `webhooks/index.{get,post}`, `webhooks/[id].delete`, `webhooks/[id]/test.post`. Every webhook route calls `requireWrite()`. |
| [api/watches/](api/watches/) | `index.{get,post}`, `[id].{get,put,delete}`, `test.post.ts` (dry-run matcher preview). Validation lives in [utils/watch-input.ts](utils/watch-input.ts). |
| [api/account/](api/account/) | `preferences.{get,put}`, `api-keys/index.{get,post}`, `api-keys/[id].delete`. POST returns the raw `gk_live_…` token exactly once. |
| [api/auth/](api/auth/) | `session.post.ts` (Firebase ID token → httpOnly `__session` cookie + user upsert), `me.get.ts`, `logout.post.ts`. |
| [api/blog/](api/blog/) | Public weekly-issue archive and `[slug]` detail. Both read `newsletter_issues`. The dedicated blog sitemap source lists them. |
| [api/newsletter/unsubscribe.post.ts](api/newsletter/unsubscribe.post.ts) | Token-based newsletter-only opt-out. It leaves tender alert preferences untouched. |
| [api/notifications/](api/notifications/), [api/push/](api/push/), [api/telegram/](api/telegram/) | Multi-channel alert plumbing: in-app inbox + `read-all`/`[id]/read`; `push/{subscribe,unsubscribe}.post` + `vapid-key.get`; `telegram/{link,unlink}.post` + `webhook.post`. |
| [api/campaign/](api/campaign/) | Cold-email surface: `unsubscribe.{get,post}` (GET renders HTML), `webhook.post.ts` (Brevo events, guarded by `CAMPAIGN_WEBHOOK_SECRET`). |
| [api/unsubscribe.get.ts](api/unsubscribe.get.ts), [api/unsubscribe.post.ts](api/unsubscribe.post.ts) | DIFFERENT surface from `campaign/unsubscribe`. It flips `users.notificationPrefs` by `users.unsubscribeToken` (List-Unsubscribe one-click). Do not merge them. |
| [api/curros/](api/curros/), [api/recopilatorios/](api/recopilatorios/) | `index.get.ts` + `[slug].get.ts` each. Static definition tables in [utils/curros.ts](utils/curros.ts) / [utils/recopilatorios.ts](utils/recopilatorios.ts) resolve LIVE against `releases`. Each `[slug]` calls `runCrossReference` from [utils/cross-reference.ts](utils/cross-reference.ts). Each index keeps its own module-level 1h cache. |
| [api/casos/](api/casos/) | `index.get.ts` + `[slug].get.ts`. The dossier collection on questioned public investment. **The index touches NO database**: one aggregation per caso would be ruinous across a hundred of them, so cards carry the figure the SOURCES published and only `[slug]` resolves a live cross-reference. `?theme=` narrows. `?summary=1` returns just the theme roster + totals, which is what the investigations hub renders. A caso with no `query` returns `crossRef: null` and never opens a Mongo connection: its money rides a channel the OCDS feed does not record. |
| [api/search/index.get.ts](api/search/index.get.ts) | Multi-entity search. `MIN_QUERY_LENGTH=2` (:8), `MAX_TIME_MS=5000` (:12). |
| [api/health.get.ts](api/health.get.ts), [api/rates.get.ts](api/rates.get.ts), [api/pauta.get.ts](api/pauta.get.ts), [api/categories.get.ts](api/categories.get.ts) | health check; BCU rate table (1h module cache in [utils/rates.ts](utils/rates.ts)); advertising spend (own 1h cache, `pauta.get.ts:23-25`); SICE taxonomy. |
| [api/canales-youtube.get.ts](api/canales-youtube.get.ts) | **No toca Mongo.** Lee el feed Atom público de los ~34 canales de `app/data/canales-youtube.ts` con seis pedidos en paralelo y 8s de tope cada uno. Caché de módulo de 1h + `routeRules` (`apiCache(60 * 60)`), y una promesa compartida para que dos pedidos simultáneos no disparen dos barridos. Un feed caído devuelve la última respuesta buena con `stale: true`; nunca vacía la página. |
| [api/parlamento/](api/parlamento) | `index.get.ts` (últimas sesiones con resumen, `?chamber=`) y `[videoId].get.ts` (una sesión con todos sus temas + vecinas). Leen `parl_sessions` y NUNCA `parl_transcripts`: la transcripción pesa ~190 KB por sesión y ninguna vista la necesita. Sólo salen las sesiones con `summarizedAt`: una a medio procesar no se publica. La lista NO devuelve los recuentos: los cuenta y manda `voteCount`, y de cada tema deja sólo título, minuto y resultado. |
| [api/dashboard/](api/dashboard/), [api/calendar/](api/calendar/), [api/saved-calls/](api/saved-calls/) | `metrics`/`spending-trends` (precomputed reads); auth'd deadline union of saved calls + watch matches; saved-call CRUD. |
| [utils/query.ts](utils/query.ts) | `escapeRegex`, `sanitizeSearch`, `safeRegex`, `toInt`, `toNumberOrNull`, `toArray`, `sourceUrl`, `compraIdFromOcid`, `awardUrl`, `ocdsJsonUrl`. |
| [utils/auth.ts](utils/auth.ts) | `SessionUser`, `ApiKeyContext`, `getUser`, `getApiKey`, `requireUser`, `requireWrite`, `assertSameOrigin`, `toPublicUser`. |
| [utils/api-key.ts](utils/api-key.ts) | `hashToken`, `generateApiKey`, `parsePrefix`, `verifyToken` (sha256 + timing-safe compare). |
| [utils/cursor.ts](utils/cursor.ts) | `Cursor {t,id}`, `encodeCursor`, `decodeCursor` — base64url `"<t>:<id>"`. |
| [utils/firebase-admin.ts](utils/firebase-admin.ts) | `adminAuth()`, `isFirebaseAdminConfigured()` (:98), `SESSION_COOKIE = '__session'`, `SESSION_MAX_AGE_MS` (14d). |
| [utils/enrichment.ts](utils/enrichment.ts), [utils/dei.ts](utils/dei.ts) | `fetchEnrichment`/`attachEnrichment` (by supplier NAME) and `deiRut`/`fetchDei`/`attachDei` (by `digits(supplierId) == rut`). |
| [utils/anomaly-feedback.ts](utils/anomaly-feedback.ts) | `feedbackSummaries`, `feedbackSummary`, `feedbackCounts` — public up/down counts + the requesting user's `myVote`/`myComment`. |
| [utils/watch-input.ts](utils/watch-input.ts) | `WATCH_CAP` (:5, env `WATCH_CAP_FREE`, default 10), `WatchPayload`, `parseWatchPayload`. Internal caps: `MAX_KEYWORDS=25`, `MAX_CATEGORIES` (env `WATCH_CATEGORY_CAP`, default 300), `MAX_BUYERS=50`, `MAX_METHODS=20`. |
| [utils/openapi.ts](utils/openapi.ts) | Hand-written literal `openApiDocument` (`openapi: '3.1.0'`, :122; 44 documented paths). Not generated. |
| [utils/cross-reference.ts](utils/cross-reference.ts) | El cruce en vivo de una ficha contra `releases`: `requireDatabase`, `runCrossReference` (totales, proveedores, rubros, serie por año, libro; `withBuyers` agrega organismos) y `CROSS_REFERENCE_META`. Lo usan los `[slug]` de curros, recopilatorios y casos. Un cambio de facet acá cambia las tres páginas. |
| [utils/curros.ts](utils/curros.ts) | `CURROS` table + `listCurroDefs`, `getCurroDef`, `curroText`, `curroToQueryParams`. |
| [utils/recopilatorios.ts](utils/recopilatorios.ts) | `RECOPILATORIOS` + `listRecopDefs`, `getRecopDef`, `recopText`, `recopToQueryParams`. |
| [utils/casos/](utils/casos/) | `types.ts` (the editorial contract + the 14 themes), `index.ts` (registry, `listCasoDefs`/`getCasoDef`/`casoText`/`casoToQueryParams`/`casoExplorerQuery`), `data/<theme>.ts` (one module per theme). Queries here **never use `buyerIds`**: the two `buyer.id` indexes added on 2026-09-04 cover the buyer profile only, and a caso query sorts by `date`, which neither serves — it still scans 2.1M docs (~13s measured, against a 9s endpoint budget). Lead with `search` ($text, ~0.65s) or `buyers`/`suppliers` (indexed names, ~2.6s). |
| [utils/database.ts](utils/database.ts), [utils/models.ts](utils/models.ts), [utils/index.ts](utils/index.ts) | One-line re-exports of `shared/connection/database` and `shared/models`. All real connection logic lives in `shared/`. |
| [types/global.d.ts](types/global.d.ts) | Declares the Nuxt server auto-imports (`defineEventHandler`, `createError`, `getQuery`, `readBody`, `setHeader`, `setCookie`, `getCookie`). That is why `cache.ts:142` calls `getQuery` with no import. |

## Entry points / how to run

```bash
cd app && npm run dev            # Nuxt dev server + Nitro API on port 3600 (nuxt.config.ts:373-375)
cd app && npm run build          # prebuild gates: check-node + mdi-subset --check + vuetify-utilities --check
cd app && npm run type-check     # nuxt typecheck
cd app && npm run lint           # eslint .

curl -s localhost:3600/api/health
curl -si 'localhost:3600/api/contracts?limit=2' | grep -i cache-control # Nitro SWR policy
curl -s 'localhost:3600/api/v1/tenders/changes?limit=2'                # cursor feed + nextCursor
curl -s -H 'x-api-key: gk_live_XXXXXXXX_...' localhost:3600/api/v1/webhooks
curl -s localhost:3600/openapi.json | head
curl -H 'cf-connecting-ip: 1.2.3.4' localhost:3600/api/search?q=aa     # only way to trigger a local 429

npm run ensure-indexes           # repo root — required before push/telegram/webhooks work
npm run webhooks                 # repo root — src/jobs/webhooks/run.ts, produce + dispatch
```

## Conventions

- **Response envelope** `{ success: true, data: … }` on 81 of 85 files under `api/`. The four exceptions are deliberate third-party/HTML contracts: [api/buyers/[id].get.ts](api/buyers/[id].get.ts), [api/campaign/unsubscribe.get.ts](api/campaign/unsubscribe.get.ts), [api/campaign/webhook.post.ts](api/campaign/webhook.post.ts), [api/telegram/webhook.post.ts](api/telegram/webhook.post.ts). Throw errors as h3 `createError({statusCode, statusMessage})` — Spanish on account/auth routes, English on public data routes.
- **Every handler calls `await connectToDatabase()` itself.** There is NO database Nitro plugin (see the comment at `api/buyers/[id].get.ts:8-12`). `ensureConnection()` is the same thing, used only by `api/dashboard/metrics.get.ts:8`.
- **Auth is opt-in per handler, never by route prefix.** Call `requireUser(event)` for reads and `requireWrite(event)` for mutations ([utils/auth.ts](utils/auth.ts):37,54); 28 route files call one of them. `requireWrite` branches: API-key callers need the `write` scope and SKIP the CSRF check, while cookie callers get `assertSameOrigin()`. Routes that only ever run from the web page (`api/auth/*`, `api/account/api-keys/index.post.ts`) call `assertSameOrigin()` explicitly.
- **Pagination, offset style:** `data.pagination = { page, limit, total, totalPages }`. Contracts adds `{ totalIsCapped, hasMore, estimatedTotalPages, currentCount }` (`api/contracts/index.get.ts:535`). `api/buyers/[id].get.ts` uses a third variant, `{page,limit,total,hasMore}`.
- **Pagination, cursor style** on `/api/v1`: `{ success, data: [...], nextCursor, hasMore }`. Build the cursor with `encodeCursor({t: ms, id})` → base64url `"<t>:<id>"` ([utils/cursor.ts](utils/cursor.ts)) and pass it back as `?since=`. Reference implementation: [api/v1/tenders/changes.get.ts](api/v1/tenders/changes.get.ts). The limit is always `toInt(q.limit, 25, 1, 50)`.
- **All user input goes through [utils/query.ts](utils/query.ts) before Mongo**: `sanitizeSearch` (120-char cap), `escapeRegex`/`safeRegex` (ReDoS guard over a ~2.2M-doc collection), `toInt(v, fallback, min, max)`, `toArray` (accepts scalar, repeated key, or comma list).
- **Never hand-write a gov link.** Derive it: `sourceUrl(ocid)` (llamado page), `awardUrl(ocid)` (adjudicación page), `ocdsJsonUrl(releaseId)`. Key on **`ocid`**, not `id` — `id` lands on a different, real contract on `ajuste_`/`cancelacion` records ([utils/query.ts](utils/query.ts):77-111).
- **Model imports drifted.** Older files use `../../utils/models`; newer ones deep-import `../../../../shared/models/<name>`, as `api/v1/*` and `middleware/apiAuth.ts:4-5` do. Prefer the deep import in new files.
- **Adding a route to the public contract = editing [utils/openapi.ts](utils/openapi.ts) by hand.** `notifications`/`push`/`telegram`/`campaign`/`curros`/`recopilatorios`/`pauta`/`rates`/`auth`/`unsubscribe`/`contracts.item-features` are deliberately undocumented internal surface.
- **Per-user caps are env-overridable consts and return 409, not 400**: `WATCH_CAP` ([utils/watch-input.ts](utils/watch-input.ts):5), `API_KEY_CAP` (`shared/models/api_key`), `WEBHOOK_SUBSCRIPTION_CAP` (`shared/models/webhook_subscription`).
- **Keyword normalization parity** comes from `shared/utils/text.normalizeKeyword`, imported at [utils/watch-input.ts](utils/watch-input.ts):2 and used at :49. The matcher only works because both sides normalize identically.

## Gotchas

- **Middleware order is ALPHABETICAL and the code depends on it**: `apiAuth.ts → auth.ts → rateLimit.ts`. `auth.ts:20` bails when `event.context.apiKey` is set; `rateLimit.ts:141` reads `event.context.apiKey`. Nitro route caching wraps the route handler, so rate limiting still runs on cache hits.
- **Only routes listed in `nuxt.config.ts:routeRules` are Redis-cached.** The key includes the full path + query string. Do not replace the list with `/api/**`: account/write routes and arbitrary POSTs must never enter a shared response cache.
- **The anomalies list is personalized.** Its rule varies by `cookie`, `authorization` and `x-api-key`, so `feedback.myVote`/`myComment` cannot cross callers. Give any new cached route that embeds request-user state the same treatment, or leave it uncached.
- **Redis is an availability layer, not a boot dependency.** Nitro logs a cache read/write failure and runs the real handler. SWR serves the last good entry while one background refresh runs. The Redis mount evicts entries after 24h, and production Redis is capped separately.
- **Contact exports have two separate guards.** `rateLimit.ts` limits each edge IP/API key to 5/min, while [utils/heavy-export.ts](utils/heavy-export.ts) permits one active export per pm2 worker across both `/api/contacts/export` and `/api/contactos/export`. Both routes use Mongo cursors and 250-row serializers. Do not replace them with `.lean()` into one 50k-row array, or with ExcelJS `writeBuffer()`.
- **Rate limiting is disabled for loopback/unknown-IP requests** (`rateLimit.ts:100-115,158-162`): `getClientId` returns `null` when there is no `cf-connecting-ip`/`x-forwarded-for`/`x-real-ip` and the socket is loopback. Deliberate — SSR `$fetch` would otherwise 429 itself and render "No encontramos ese contrato". Two consequences: you cannot reproduce a 429 locally without faking a header, and a direct-to-origin attacker hitting 127.0.0.1 is unlimited.
- **Los subpedidos del render SSR tienen su propio cupo: 300 por minuto por IP del visitante** ([utils/request-origin.ts](utils/request-origin.ts), `renderLimiter` en `rateLimit.ts`). `event.$fetch` copia `cf-connecting-ip` del visitante, así que la regla de arriba nunca los veía como internos. Antes cada página gastaba de 2 a 5 lugares del cupo de 60 por minuto. El 18-12-2026 unas 8.600 páginas por día contestaban 429. El detector exige dos señales del pedido de `node-mock-http`: la propiedad `__unenv__` y un `socket` que no es `net.Socket`. Si falta una, el pedido cuenta como de afuera. Prueba: `tests/unit/rate-limit-ssr.test.ts`.
- **Limiter state is still per-process** (`rateLimit.ts:11`), so two pm2 workers make its effective ceiling 2× configured. The heavy-export slot is deliberately per-worker too: two exports box-wide at most. The Nitro response cache is shared through Redis, but [utils/rates.ts](utils/rates.ts):11, [api/pauta.get.ts](api/pauta.get.ts):25 and the curros/recopilatorios module caches stay per-worker.
- **`/api/contracts` hard-caps `page` at 100 and throws 400 past it** (`api/contracts/index.get.ts:330-336`). It caps `limit` at 50, and caps counts at 10001 with `totalIsCapped:true` (`:298-299`), so the UI must render "10,000+". `?count=false` skips the count and returns `total: null`; `hasMore` is then inferred from row count.
- **`/api/v1/awards/changes` sorts on `date` ALONE with no `_id` tiebreak**, so it can ride the `tag_1_date_-1` index over 2.2M releases (`api/v1/awards/changes.get.ts:8-13,33`). Awards sharing an identical `date` at a page boundary CAN be skipped. Do NOT "fix" this by adding the tiebreak: it forces a blocking in-memory sort and times out.
- **`apiAuth.ts` throws a hard 401 on any malformed/revoked key** (`:40,44`); it never downgrades to anonymous. A stale key sent to a *public* route fails where sending no header succeeds.
- **A bad session cookie is silent, not an error**: `auth.ts:33-36` swallows everything and sets `user = null`. A 401 from `requireUser` therefore never tells you whether Firebase Admin is misconfigured — check `isFirebaseAdminConfigured()` ([utils/firebase-admin.ts](utils/firebase-admin.ts):98). With Firebase env vars missing, the whole auth surface degrades to anonymous.
- **`auth.ts:30` does a `UserModel.findOne({uid})` on EVERY cookie-carrying `/api/*` request**, uncached. `apiAuth.ts` additionally does an `ApiKeyModel` + `UserModel` lookup per keyed request; only the `lastUsedAt` write is throttled, to 1/min/key (`apiAuth.ts:22,54-60`).
- **`MONGODB_URI` must NOT go into nuxt.config `runtimeConfig`.** A runtimeConfig default is evaluated at BUILD time and was baking the prod DB password into `.output/server/chunks/nitro/nitro.mjs` (`app/nuxt.config.ts:299-306`). The server reads `process.env.MONGODB_URI` at runtime through `shared/config.ts`.
- **`/openapi.json` and `/docs` live in [routes/](routes/), not `api/`.** `rateLimit.ts:135` only matches `/api/`, so middleware neither limits nor caches them. Both set their own `cache-control: public, max-age=3600`.
- **`releases.buyer.id` gained an index on 2026-09-04** — `buyer.id_1_amount.primaryAmount_-1` and `buyer.id_1_sourceYear_1`, both in [scripts/ensure-indexes.ts](../../scripts/ensure-indexes.ts). Before that a `buyer.id`-led query scanned 2,1M docs (~13s measured, against a 9s endpoint budget) and was the source of the `[contracts] count failed` line in the production log. The two new indexes cover the buyer profile: the contract list sorted by amount, and the per-year histogram of the stats facet. **Any other shape is still a COLLSCAN** — a `buyer.id` query that sorts by `date`, or filters by a second field, matches neither index. Check before you add one, and prefer `buyer.name` (also indexed) when the name is available.

## Related

- Repo-wide instructions: [CLAUDE.md](../../CLAUDE.md) — root project memory.
- Frontend that consumes these routes: [app/context.md](../context.md) — pages call them as URL strings via `useFetch`/`useMonitorApi`; `runtimeConfig.public.apiBase = '/api'` (`app/nuxt.config.ts:313`).
- Models, connection singleton and pure algorithms these routes import: [shared/context.md](../../shared/context.md) — `shared/models` (single source of truth for every collection), `shared/connection/database`, `shared/matching/match`, `shared/webhooks/sign`, `shared/utils/{text,units,real-value,ocid}`.
- Jobs that WRITE the collections these routes read, and that deliver the webhooks this API only registers: [src/jobs/context.md](../../src/jobs/context.md).
- Ingestion layer that fills `releases`: [src/context.md](../../src/context.md).
- Index migration (`autoIndex` is off globally — no index exists unless declared there) and ops/deploy: [scripts/context.md](../../scripts/context.md).
- Design contract for anything user-facing these routes feed: [app/DESIGN.md](../DESIGN.md).
