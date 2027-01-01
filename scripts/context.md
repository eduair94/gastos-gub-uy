# scripts/ — operational and build scripts

The repo's one-shot CLI drawer: index migrations, DB export/import, the production deploy, generated-asset builders wired into the Nuxt `prebuild`, and live-feed diagnostics. Recurring work lives in `../src/jobs/`, not here — see [Conventions](#conventions).

25 script files sit flat here, plus a `verify/` directory. 14 have an npm alias in the root `package.json`. Run the rest with `npx tsx scripts/<f>.ts`.

## Map

| Path | Purpose |
| --- | --- |
| [ensure-indexes.ts](ensure-indexes.ts) | **The single source of truth for every index in the system** (Mongoose `autoIndex` is off). `INDEX_SPECS` for `releases` at :45–152, each with a `rationale`; side-collection `createIndex` calls at :364+. Skips indexes that already exist. Uses the raw `mongodb` MongoClient, not mongoose. |
| [deploy-dashboard.mjs](deploy-dashboard.mjs) | The production deploy: lockfile mutex → supported Node → staged build → merge old hashed chunks/assets → smoke-boot (data, sitemaps, and every page without HTTP 500: [lib/check-pages.mjs](lib/check-pages.mjs)) → atomic swap → pm2 rolling reload → health check → auto-rollback. Production runs two cluster workers, so a deploy does not intentionally stop the site. |
| [sync-crawler-env.mjs](sync-crawler-env.mjs) | Lo corre el deploy. Pasa los secretos `CRAWL4AI_API_TOKEN`, `GOOGLE_SEARCH_URL` y `MEVIR_READER_TOKEN` de GitHub al `.env` del servidor. Un secreto que falta no cambia nada. Comparte [lib/env-file.mjs](lib/env-file.mjs) con el script de abajo. |
| [home-reader/mevir.mjs](home-reader/mevir.mjs) | Corre en un equipo de Uruguay (servidor, `C:\Servidor\gastos-mevir`, tarea `Gastos-Mevir`, minuto 10). Lee la lista de MEVIR y la manda al sitio con la clave de `token.txt`. Sin dependencias. El deploy no lo actualiza: si cambia, copialo a mano. |
| [sync-info-requests-env.mjs](sync-info-requests-env.mjs) | Lo corre el deploy. Pasa los secretos `INFO_REQUESTS_*` de GitHub al `.env` del servidor, y el secreto de los enlaces también a `app/.env`. Los secretos mandan: borrar uno borra el dato del servidor y deja `INFO_REQUESTS_ENABLED=false`. El log del deploy es público: imprime nombres de variables, nunca valores. |
| [sync-donations-env.mjs](sync-donations-env.mjs) | Lo corre el deploy. Pasa `MERCADOPAGO_ACCESS_TOKEN`, `PAYPAL_CLIENT_ID` y `PAYPAL_CLIENT_SECRET` de los secretos de GitHub al `.env` del servidor. Los secretos mandan: borrar uno apaga ese medio. |
| [check-node.mjs](check-node.mjs) | Fails hard outside the Node range Nuxt 4 supports. `app` `prebuild` runs it automatically. |
| [node-support.mjs](node-support.mjs) | The Node range, in one place: `supportsNuxt()` for the build guard, `isDeployBuildNode()` for the deploy. [node-support.test.ts](../tests/unit/node-support.test.ts) compares it with `app/package.json` and with Nuxt itself. |
| [build-site-pages.mjs](build-site-pages.mjs) | Arma `app/server/utils/site-pages.json`: las páginas escritas que leen el buscador del sitio y el MCP. `npm run build:site-pages`. `tests/unit/site-pages.test.ts` falla si quedó vieja. |
| [build-mdi-subset.mjs](build-mdi-subset.mjs) | Scans `app/` for `mdi-*` literals plus Vuetify's internal aliases. Emits `app/assets/fonts/mdi-subset.woff2` (:37) and `app/assets/scss/mdi-subset.scss` (:38). Both COMMITTED. `--check` (:43) fails when source uses an icon the committed subset lacks. |
| [build-vuetify-utilities-subset.mjs](build-vuetify-utilities-subset.mjs) | Copies the Vuetify utility rules the templates use out of `vuetify/lib/styles/utilities.css` into `app/assets/scss/vuetify-utilities-subset.css` (:31), plus `app/assets/scss/vuetify-base.css` (:32). It never re-derives them. `--check` at :36. |
| [check-freshness.ts](check-freshness.ts) | `npm run check:freshness`. Sólo lee. Sale con 1 si una colección lleva más días sin escribirse que lo que su cron permite. |
| [check-empty-space.mjs](check-empty-space.mjs) | `npm run check:empty-space`. Abre en un Chrome cada ruta de `app/pages`, a 1440, 1024 y 390px. Sale con 1 si encuentra una franja vacía de más de 160px, una columna que termina más de 320px antes que la de al lado, un mapa de más del 75% de la pantalla o un ítem de lista en blanco. Falla también si una ruta no responde 200 o redirige. No mide las páginas con sesión: las nombra al terminar. Una ruta nueva con parámetro necesita un ejemplo en [lib/page-routes.mjs](lib/page-routes.mjs). Corre solo después de cada deploy ([empty-space.yml](../.github/workflows/empty-space.yml)). |
| [check-layout-guards.mjs](check-layout-guards.mjs) | Text scan over `app/pages`, `app/components` and `app/layouts` for nine defects. All render fine and fail silently. (1) A `padding` shorthand with a `0` inline slot on an element that also carries `.u-container`: the scoped selector outranks `.u-container`'s `padding-inline`, so the page goes edge-to-edge (`/analytics/genero` shipped this). (2) `var(--s-10+)`, off a scale that stops at `--s-9`: the whole declaration is invalid and gets dropped (`/analytics/senales`, `/analytics/omisos`). (3) A `#cell:` slot that emits a chip beside another element with no `.chip-row` wrapper: Vue condenses the newline, so they render welded. (4) `<v-pagination>`, which needs 432px and pushes the document sideways. (5) A white label on `--celeste-deep`, `--celeste` or `--alerta`, also through a `:hover` rule: those fills turn light in dark mode (`/apoyar` shipped this). Use `.u-cta`. (6) `outline: none` with no `:focus-visible` rule for the same class. (7) A literal vertical padding or margin over 64px, or a `min-height` of 50vh or more. (8) `grid-template-columns: 1fr`: that column does not shrink below its content, and a long name pushes the page sideways (the ANTEL supplier page shipped this). Use `minmax(0, 1fr)`. (9) A `<details>` or a `<v-expansion-panel>` outside `<CollapsePanel>`. Exits non-zero on a finding. `app` `prebuild` runs it, so a regression fails the deploy build. `npm run check:layout`. |
| [build-og-image.mjs](build-og-image.mjs) | Renders `app/public/og-default.png` by screenshotting inline HTML with the local Chrome (`CHROME_PATH` or a probe list). One-shot; output committed. `useSeo()` had always emitted an `og:image` that 404'd. |
| [refresh-public-accounts.ts](refresh-public-accounts.ts) | `npm run refresh-public-accounts`. Busca la planilla del MEF, verifica que las partes suman el total y escribe `app/data/public-accounts.json`. Corrélo una vez por mes. |
| [build-uruguay-geo.mjs](build-uruguay-geo.mjs) | One-shot geometry baker: geoBoundaries URY ADM1 (pinned commit `9469f09`) → Douglas-Peucker → Web-Mercator → `app/assets/geo/uruguay-dept-paths.ts`, keyed by Intendencia `buyer.id` `80-1`…`98-1`. Needs network once. The runtime never fetches. |
| [capture-screenshots.mjs](capture-screenshots.mjs) | Regenerates `docs/screenshots/*.png` from the LIVE site with Playwright. Defaults: `--base https://conlatuya.checkleaked.cc` (:26), `--out <cwd>/docs/screenshots` (:27). Playwright is deliberately NOT a repo dependency. No npm alias. |
| [seed-dev-db.ts](seed-dev-db.ts) | **Local-dev fixture generator** (`npm run seed:dev`, driven by `just run`). WIPES `releases` + `supplier_contacts` and refills them with synthetic OCDS-shaped data — 19 Intendencias + ministries + salud/entes/educación buyers × 8 years. It then shells out to the REAL jobs (`refresh-analytics`, `detect-anomalies`, `refresh-dept-indicators`, `refresh-organism-groups`, `refresh-product-analytics`, `backfill-open-calls`, `refresh-contacts`, `populate-filters`), so it duplicates no derived-collection logic. Seeded PRNG (`--seed=N`); `--releases-only` skips the job chain. **Refuses any `MONGODB_URI` that isn't `localhost`/`127.0.0.1`/`mongo`.** Exits non-zero if any chained job failed. Buyer ids match `shared/organism-groups.ts` exactly. Not real spending data. |
| [withdraw-tracking.ts](withdraw-tracking.ts) | Retira un seguimiento y guarda el motivo. En producción se corre desde Actions, con el flujo «Retirar un seguimiento» (`withdraw-tracking.yml`). |
| [export-database.ts](export-database.ts) | Full DB export: `mongodump` and/or custom JSON (`--format mongodump\|json\|both`, `--output/-o`, `--collections a,b`, `--no-indexes`, `--no-compress`, `--help`; parsing at :296+). Also writes indexes + metadata. |
| [import-database.ts](import-database.ts) | Counterpart importer: `mongorestore` / json / `auto` format detection at :61-63, optional index recreation at :85-86. |
| [create-text-index.ts](create-text-index.ts) | Creates the `comprehensive_text_search` `$text` index on `releases` (:107). Drops pre-existing text indexes first (:39, :46). |
| [update-text-index-for-exact-search.ts](update-text-index-for-exact-search.ts) | **Drops** the existing text index (:48) and recreates it as `comprehensive_text_search_exact` with `default_language:'none'` (:105-106), so stemming is off and exact phrases match. See [Gotchas](#gotchas). |
| [sync-year-zip.ts](sync-year-zip.ts) | Imports ONE year from `db/5203/extracted/<year>` (:26) through the legacy `ReleaseUploader`, the still-usable form of the bulk/zip ingest path. Exits 1 without `mongoUri`. |
| [audit-recent-sync.ts](audit-recent-sync.ts) | Samples recently-synced releases and re-fetches them from the live OCDS feed via `ReleaseRSSFetcher`. Reports %STALE, a changed-field breakdown, and the count of non-final releases the weekly reconcile will refresh. Run it ON the server. |
| [check-release.ts](check-release.ts) | Diagnose ONE release: in Mongo? fresh? still matching the live API? Accepts a release id, an ocid, or a free-text fragment matched against supplier/buyer/title. |
| [audit-unexplained-anomalies.ts](audit-unexplained-anomalies.ts) | One-off. Dumps FULL context to JSON for every anomaly with `aiVerdict.explainable === 'no'`: line total, award total, baseline span, and whether características exist under a case-insensitive `canonicalUnit` match. |
| [campaign-stats.ts](campaign-stats.ts) | Read-only cold-email funnel over `campaign_sends`: 9-status funnel overall + per rubro, plus a best-effort signup count. `--campaign=<campaignId>`. |
| [refresh-pliego-summaries.ts](refresh-pliego-summaries.ts) | Audits and refreshes summaries the legacy truncated pipeline generated. Dry-run by default. `--commit` force-regenerates atomically and keeps the previous cache when the provider fails. Supports `--ids=a,b`, `--limit=1..15`, and `--dates-only --commit` for a no-AI official-date repair. |
| [migrate-dates.ts](migrate-dates.ts) | One-shot string→Date migration on `releases`: top-level `date`, `awards[].date`, document `datePublished`, tender periods. Raw MongoClient; reads `MONGODB_URI` + `MONGODB_DB` (:7-8). |
| [verify-casos.ts](verify-casos.ts) | The LIVE half of the caso (investigation dossier) contract. Fetches every source URL in `app/server/utils/casos/dossiers/`. Resolves every cross-reference query against `releases` through the REAL `buildContractFilters`, so the check cannot drift from the endpoint. Exits non-zero on a dead URL (404/410/DNS) or a query returning 0. It reports a 401/403/405 and tolerates it: several Uruguayan outlets answer bots that way. `--urls` / `--queries` / `--slug=<s>`. `npm run verify:casos`. The PURE half is `tests/unit/casos-structure.test.ts`, which `npm test` picks up. |
| [casos-resolve-queries.ts](casos-resolve-queries.ts) | Authoring aid for new casos. Turns organism / supplier / keyword hints into a query the explorer understands, probes each candidate against the live collection, and keeps the first that returns a usable set. Candidate order is supplier → keyword+buyer names → buyer names. A BARE keyword search is deliberately never a candidate: a nationwide keyword match is not "the contracts of this case". Never emits `buyerIds`, because `buyer.id` is unindexed and a query led by it scans 2.1M docs (~13s measured). Caches the buyer table to `CASOS_BUYER_CACHE` (default `buyers-cache.json`, gitignored). |
| [casos-emit.mjs](casos-emit.mjs) | Writes `app/server/utils/casos/dossiers/<theme>.ts` from the resolved authoring JSON. One-way authoring aid, NOT a build step: once committed, the emitted modules are the source of truth and you edit them by hand. |
| [check-specific-entry.ts](check-specific-entry.ts) | LEGACY one-off debug. Hardcodes ObjectId `6894e567fbc85dc56ba8c864` (:8) + `AMOUNT_CALCULATION_VERSION = 2` (:25) to explain the amount-migration query. No alias. |
| [explain-query-logic.ts](explain-query-logic.ts) | LEGACY one-off debug, same hardcoded ObjectId (:9). Prints the amount-migration query conditions. |
| [create-supplier-id-index.ts](create-supplier-id-index.ts) | LEGACY/DEAD. Creates a single-field `awards_suppliers_id_1`. The compound `awards.suppliers.id_1_date_-1` in `ensure-indexes.ts` supersedes it (same prefix). Untouched since Aug 2025. |
| [populate-anomalies.ts](populate-anomalies.ts) | **DEAD — 0 bytes.** `npm run detect-anomalies` (`src/jobs/detect-anomalies.ts`) replaces it. |

## Entry points / how to run

```bash
# Indexes (run this after adding any new lead-field query anywhere)
npx tsx scripts/ensure-indexes.ts --dry-run     # print the plan, touch nothing
npm run ensure-indexes                          # build in background

# Deploy the Nuxt dashboard
npm run deploy:dashboard:dry                    # build + verify + smoke, no swap
npm run deploy:dashboard                        # full atomic deploy + health check

# Local dev fixture (WIPES releases + supplier_contacts; refuses a non-local URI)
just run                                        # container + seed + dev server, from scratch
npm run seed:dev                                # reseed an existing local Mongo
npm run seed:dev -- --releases-only             # skip the derived-data job chain
npm run seed:dev -- --seed=42                   # a different reproducible fixture

# Generated assets (regenerate + COMMIT the output)
npm run build:mdi-subset      && npm run check:mdi-subset
npm run build:vuetify-utilities && npm run check:vuetify-utilities
npm run build:og-image                          # needs local Chrome
npm run build-uruguay-geo                       # needs network once

# Text index (search)
npm run create-text-index
npm run update-text-index-exact                 # DROPS then recreates — see gotchas

# DB export / import  (note the `--` before flags)
npm run export-db -- --format json --output ./backup
npm run import-db -- --help

# Diagnostics / one-offs (no npm alias)
npx tsx scripts/check-release.ts adjudicacion-496833
npx tsx scripts/check-release.ts URBITEL
npx tsx scripts/audit-recent-sync.ts 5 300
npx tsx scripts/audit-unexplained-anomalies.ts
npx tsx scripts/campaign-stats.ts --campaign=promo1
npm run refresh-pliego-summaries -- --limit=12
npm run refresh-pliego-summaries -- --ids=1349474,1350881 --commit
npx tsx scripts/sync-year-zip.ts 2025
npx tsx scripts/migrate-dates.ts

# Screenshots (Playwright installed ad hoc)
npm i -D playwright && npx playwright install chromium
node scripts/capture-screenshots.mjs --base http://localhost:3600 --out /tmp/shots
```

## Conventions

- **CLI shape**: open with `#!/usr/bin/env tsx` (or `node` for `.mjs`), then a block comment stating WHY and the exact usage line, then flag parsing. See [ensure-indexes.ts](ensure-indexes.ts):1-15, [deploy-dashboard.mjs](deploy-dashboard.mjs):1-17, [campaign-stats.ts](campaign-stats.ts):1-10.
- **Anything destructive or generated ships a safe mode**: `--dry-run` ([ensure-indexes.ts](ensure-indexes.ts):337, [deploy-dashboard.mjs](deploy-dashboard.mjs):51) or `--check` ([build-mdi-subset.mjs](build-mdi-subset.mjs):43, [build-vuetify-utilities-subset.mjs](build-vuetify-utilities-subset.mjs):36). Follow this in a new script.
- **Commit generated assets; the deploy does not build them** (`mdi-subset.woff2/.scss`, `vuetify-utilities-subset.css`, `vuetify-base.css`, `uruguay-dept-paths.ts`, `og-default.png`). See [Gotchas](#gotchas).
- **Never drop an index in a migration.** [ensure-indexes.ts](ensure-indexes.ts):7-10 only *reports* redundancy, and always builds `{background:true}` ([ensure-indexes.ts](ensure-indexes.ts):240). The two text-index scripts are the deliberate exception.
- **Put every new index spec in `INDEX_SPECS`**, with a `name`, a `key` and a prose `rationale` that names the query it unblocks ([ensure-indexes.ts](ensure-indexes.ts):50-58). Adding `.index()` to a schema in `shared/models/` does nothing.
- **Two DB-access styles coexist.** Use the raw `mongodb` `MongoClient` for pure migrations ([ensure-indexes.ts](ensure-indexes.ts):18, [migrate-dates.ts](migrate-dates.ts):2). Use `connectToDatabase()` + models from `shared/` for anything that needs the schemas ([audit-recent-sync.ts](audit-recent-sync.ts):16-17, [campaign-stats.ts](campaign-stats.ts):11-14). Pick the raw MongoClient when you don't want the `shared/config` dotenv side effect.
- **Live-feed diagnostics go through `ReleaseRSSFetcher`** (`src/services/release-rss-fetcher.ts`), the single gateway to comprasestatales. [audit-recent-sync.ts](audit-recent-sync.ts):18 and [check-release.ts](check-release.ts):20 each instantiate it with their own UA string.
- **Put recurring work in `src/jobs/`.** Expose it as an `npm run <job>` alias; `src/cronserver.ts` spawns it via `runJobProcess('jobs/<name>')`. Do not add a cron-shaped script here.

## Gotchas

- **`npm run build` (root `tsc`) does not typecheck this directory.** `tsconfig.json` `include` is only `src/**/*` + `shared/**/*`. A type error in any `scripts/*.ts` surfaces only when you run the script under `tsx`.
- **Check which `.env` rule applies before you assume which DB you hit.** `shared/config.ts` calls dotenv with `{ override: true }`, so for any script that imports from `shared/` (models, `connectToDatabase`, `mongoUri`), the root `.env` **beats an inline/shell `MONGODB_URI`**. [ensure-indexes.ts](ensure-indexes.ts):20 calls plain `config()` (no override) and reads `process.env` directly (:23), so it *does* honour the shell env. The two halves of `scripts/` behave differently.
- **`ensure-indexes.ts` hardcodes the database name**: `DB_NAME = 'gastos_gub'` and `COLLECTION = 'releases'` at [ensure-indexes.ts](ensure-indexes.ts):24-25. A `MONGODB_URI` pointing at a different DB is ignored for DB selection — the script builds indexes in `gastos_gub` on that host.
- **`update-text-index-exact` DROPS the live text index before it recreates it** ([update-text-index-for-exact-search.ts](update-text-index-for-exact-search.ts):48). On a ~2.1M-doc collection, `$text` search stays degraded until the rebuild finishes. The name it creates, `comprehensive_text_search_exact` (:105), must match `shared/models/release.ts`. Otherwise mongoose tries to create a second text index and Mongo rejects it — one text index per collection.
- **npm swallows flags without `--`**: write `npm run export-db -- --format json`, not `npm run export-db --format json`. (`export-database.ts`'s own help text at :370 shows the wrong form.)
- **`export-database.ts` loads a whole collection into memory** — `collection.find({}).toArray()` at [export-database.ts](export-database.ts):209. Do NOT run `--format json` against `releases` (~2.2M docs); use `mongodump`.
- **`import-database.ts` index restore is fragile**: it spreads the whole `listIndexes` doc into `createIndex` options, passing `key`/`v`/`ns` through. Prefer re-running `npm run ensure-indexes` after a restore.
- **The deploy health check is not a ping.** [deploy-dashboard.mjs](deploy-dashboard.mjs) hits `/api/contracts?limit=1&hasAmount=true` with a per-stage `__deploy_health` nonce, and requires HTTP 200 plus at least one contract. The nonce stops Redis from masking a bad process or DB with an old cache hit.
- **The smoke test reads `app/.env`, not your shell env** ([deploy-dashboard.mjs](deploy-dashboard.mjs):293 `parseEnvFile(ENV_FILE)`). A good `MONGODB_URI` exported in the shell will not rescue a stale `app/.env`.
- **The rollback window is short.** The deploy deletes `.output-prev` as soon as the post-deploy health check passes ([deploy-dashboard.mjs](deploy-dashboard.mjs):406). After a successful deploy there is nothing to roll back to.
- **Rolling compatibility depends on hashed fallbacks.** Before the atomic swap, the deploy copies only missing files from live `.output` into staging. Old cluster workers and already-open browsers can therefore finish requests against their old hashed chunks/assets while pm2 replaces workers. The new build wins every collision.
- **The deploy lock is stealable**: after 30 min (`STALE_LOCK_MS`, [deploy-dashboard.mjs](deploy-dashboard.mjs):48), or when a same-host holder pid is dead ([deploy-dashboard.mjs](deploy-dashboard.mjs):80-86). Only the 30-minute backstop releases a hung deploy on a *different* host.
- **Exit code 4 = build-config regression**: [deploy-dashboard.mjs](deploy-dashboard.mjs):275-278 aborts if the staging dir stayed empty while the live `.output` mtime changed — i.e. `app/nuxt.config.ts` no longer honors `NITRO_OUTPUT_DIR`. Don't "simplify" that config block.
- **The deploy never builds on the Node that runs it, unless that Node is a supported 22 or 24.** The prod daemon runs Node 26. [deploy-dashboard.mjs](deploy-dashboard.mjs) relocates the build to `DEPLOY_NODE`, or to the highest supported 22 it finds in `NVM_HOME`/`NVM_DIR`.
- **Regenerate the subset whenever you add an `mdi-*` icon or a Vuetify utility class.** `app` `prebuild` runs both `--check` scripts, so a stale subset breaks the Nuxt build. That failure is intentional; fix it by running the builder and committing the regenerated asset.
- **`audit-unexplained-anomalies.ts` header lies about its output path**: the comment says `scratchpad/unexplained-context.json`, the code writes `./scratchpad-unexplained-context.json` (or `$AUDIT_OUT`).
- **`build-og-image.mjs` needs a real Chrome** on the box (`CHROME_PATH` or its hardcoded probe list) — it will not run in a bare container. For `capture-screenshots.mjs`, see the [Map](#map).
- **Do not extend anything the [Map](#map) marks `LEGACY` or `DEAD`.**
- **Shared working tree.** Multiple agent sessions share one checkout. Check the branch first, stage explicit paths, never `git add -A`.

## Related

- [../src/context.md](../src/context.md) — ingestion + cron scheduler (`cronserver.ts`, uploaders, `amount-calculator`).
- [../src/jobs/context.md](../src/jobs/context.md) — the scheduled batch/analytics jobs these scripts complement.
- [../shared/context.md](../shared/context.md) — models, connection singleton, and why `autoIndex` is off (the reason `ensure-indexes.ts` exists).
- [../app/context.md](../app/context.md) — the Nuxt app this directory builds assets for and deploys.
- [../tests/context.md](../tests/context.md) — the tsx-assertion test suite.
- [../CLAUDE.md](../CLAUDE.md) — repo-wide instructions.
