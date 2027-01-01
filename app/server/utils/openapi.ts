/**
 * OpenAPI 3.1 specification for the public Gastos Gub API.
 *
 * This documents the real, deployed Nitro endpoints under `/api`. It is served as JSON at
 * `/openapi.json` and rendered with Scalar at `/docs`.
 *
 * Keep this in sync when adding or changing endpoints in `server/api/**`. The reads that are not here
 * live in `openapi-reads.ts`. `tests/unit/openapi-coverage.test.ts` fails when one is missing.
 */

import { assistantPaths, assistantTag } from './openapi-assistant'
import { pressFilters, readPaths, readSchemas } from './openapi-reads'

const APP_NAME = 'Con la tuya contribuyente'

const DESCRIPTION = `
Open API for **Uruguay government procurement data** (contracts, licitaciones, suppliers, buyers and
spending analytics), sourced from [comprasestatales.gub.uy](https://www.comprasestatales.gub.uy) OCDS
releases. **Read endpoints need no authentication**; a free API key raises your rate limit and unlocks
your account features (alerts, saved calls) for Zapier / MCP integrations — see **Authentication** below.

Every read endpoint sends \`Access-Control-Allow-Origin: *\`, so a web page or a notebook can call it directly from the
browser. Writes do not: call them from a server, where your key stays private.

Use it freely to build dashboards, run research, or check public spending. 💛

### Quick start

\`\`\`bash
# Latest contracts (newest first)
curl "https://conlatuya.checkleaked.cc/api/contracts?limit=5"

# Summary statistics for a filter set (count, total, exact median, top buyers)
curl "https://conlatuya.checkleaked.cc/api/contracts/stats?year=2024&search=ambulancia"

# Full-text search across contracts, suppliers and buyers
curl "https://conlatuya.checkleaked.cc/api/search?q=relojes&type=all"

# One contract by its OCDS id / release id
curl "https://conlatuya.checkleaked.cc/api/contracts/adjudicacion-496833"
\`\`\`

### Conventions

- **Base path:** every endpoint lives under \`/api\`.
- **Responses:** JSON. Most look like \`{ "success": true, "data": ... }\`.
- **Errors:** non-2xx responses carry a \`statusMessage\` describing what went wrong.
- **Unknown parameters:** a misspelled filter is ignored, so the response covers everything. The response header
  \`X-Undocumented-Params\` names each parameter this document does not list. A few of those work for the site's own pages and can
  change without notice. Check the header while you develop.
- **Money:** amounts are in the contract's original currency; \`amount.primaryAmount\` is a
  normalized value in **UYU** (Uruguayan pesos) for cross-currency sorting and filtering.
- **Dates:** ISO-8601 strings. **Dates that come from the source hold Uruguay local time, although
  they end in \`Z\`.** \`tenderPeriod.endDate: "2026-12-28T10:00:00.000Z"\` means 10:00 in Montevideo,
  which is 13:00 UTC. This applies to \`date\`, \`publishDate\`, \`tenderPeriod\`, \`enquiryPeriod\`
  and the webhook \`endDate\`. Add 3 hours before you compare them with the current time. Dates that
  this site writes (\`firstSeenAt\`, \`lastSyncedAt\`, \`detectedAt\`) are real UTC.
- **Provenance:** every contract carries a \`sourceUrl\` pointing at the canonical public record
  on comprasestatales.gub.uy, so any number here can be checked against the source.

### Data quality — please read before quoting totals

This API republishes source data as-is. Five things matter if you plan to compute or cite figures:

- **A few records carry impossible quantities.** On 2026-12-24, 4 releases report
  \`amount.primaryAmount\` >= 5e10 UYU and hold 27.5% of the entire sum. They are arithmetic
  artefacts, not spending: \`adjudicacion-1154329\` declares 850,000 units of wire fence at 461,611
  UYU each. The bad value is the **quantity**, and it comes from the source.
  Consequence: **a sum you compute yourself is not robust.** Prefer \`medianValue\` from
  \`/api/contracts/stats\`. The totals of that endpoint leave these records out and report them in
  \`excluded\`. The lists still include them.
- **An amendment repeats its award.** A release with \`tag: ["awardUpdate"]\` restates the whole
  purchase with a correction, and this site copies the correction into the award. If you add both, you
  count the purchase twice. Send \`tag=award,tender\` to \`/api/contracts\` before you add amounts.
  \`/api/contracts/stats\` never adds amendments and reports them in \`amendments\`.
- **\`tender.status\` is absent from 69% of the calls** and from every award, and only
  ever holds \`active\` or \`cancelled\`. It is a weak filter; do not read a missing status as "unknown
  outcome".
- **\`tender.procurementMethod\` only carries the English OCDS enum** (\`open\`/\`direct\`/\`limited\`).
  The field with real, useful values is \`tender.procurementMethodDetails\` (\`Compra Directa\`,
  \`Licitación Abreviada\`, …). Every call (\`tag=tender\`) carries it. No award does, and 70% of the
  awarded purchases have no call in this feed: their procedure is only on the official page.
- **The procedure and the amount live on different releases.** \`procurementMethodDetails\` is on the
  call (\`llamado-*\`) releases, which carry no award amount. The amount is on the award
  (\`adjudicacion-*\`) releases, which in this feed carry no \`tender\` object. So a
  \`procurementMethodDetails\` filter matches calls only: \`/api/contracts/stats\` returns their
  \`count\` and \`byYear\` counts, without a total or a median. Spend by procedure needs a join of
  both releases on \`ocid\`, which this API does not do.

### Rate limits

- **60 requests/minute** per IP across \`/api\`.
- **30 requests/minute** per IP for \`/api/search\`.
- **5 requests/minute** for \`/api/contacts/export\` and \`/api/contactos/export\`, also with an API key.

Exceeding the limit returns **429 Too Many Requests** — please slow down and retry after ~60s.
Limits are held in memory per server process, so the effective ceiling scales with the number of
processes serving traffic.

### Caching

\`/api/contracts/filters\` answers from an in-process cache: \`filter_data\`-backed facets for 15 min,
the derived \`procurementMethodDetails\` and \`currencies\` facets refreshed by a background scan every
6h, and \`amountBounds\` for 15 min.

The server also keeps most public answers for a short time: 1 to 2 minutes for lists and profiles, 5 to 30
minutes for analytics, and 1 hour for the yearly series. Asking again sooner returns the same answer.

### Authentication (API keys)

Public read endpoints need **no** authentication. An **API key is optional on reads** but raises your
rate limit from 60 req/min (per IP) to **600 req/min** (per key) — worth it for pollers and dashboards.

Account endpoints (your alerts/*watches*, saved calls, preferences, calendar) **require** a key with the
\`write\` scope, or the web session. Create keys at [/app/api-keys](/app/api-keys). Send the key either way:

\`\`\`bash
# As a bearer token
curl -H "Authorization: Bearer gk_live_xxx" "https://conlatuya.checkleaked.cc/api/watches"
# …or the x-api-key header
curl -H "x-api-key: gk_live_xxx" "https://conlatuya.checkleaked.cc/api/watches"
\`\`\`

Keys look like \`gk_live_<8>_<32>\`. The full secret is shown **once** at creation — store it safely.
A revoked or malformed key returns **401**; a read key used on a write endpoint returns **403**.

### Integrations (Zapier & MCP)

This spec is the contract for third-party integrations. Point any OpenAPI-aware tool (Zapier, a custom
GPT, an MCP-from-OpenAPI generator) at \`/openapi.json\`. For polling triggers ("new tender", "new
anomaly") use the cursor endpoints under \`/api/v1/*/changes\`. For push, subscribe a webhook at
\`/api/v1/webhooks\`.

For AI assistants the site runs an **MCP server** at \`/api/mcp\` (Streamable HTTP, no key, no installation). Its tools reach
every public read of this document:

\`\`\`bash
claude mcp add --transport http conlatuya https://conlatuya.checkleaked.cc/api/mcp
\`\`\`
`

const okWrapper = (dataRef: object) => ({
  type: 'object',
  properties: {
    success: { type: 'boolean', example: true },
    data: dataRef,
  },
})

const TAG_PARAMETER = {
  name: 'tag',
  in: 'query',
  description: 'Stage of the purchase. The award carries the supplier and the amount. An `awardUpdate` repeats the amount of its '
    + 'award: leave it out when you add amounts. Repeat for multiple. Default: every stage.',
  schema: { type: 'array', items: { type: 'string', enum: ['tender', 'tenderUpdate', 'tenderAmendment', 'tenderCancellation', 'award', 'awardUpdate', 'awardCancellation'] } },
  style: 'form',
  explode: true,
  example: ['award', 'tender'],
}

const SINCE_PARAM = {
  name: 'since',
  in: 'query',
  description: 'A previous `nextCursor`, or an ISO date (UTC unless it has an offset). Anything else is a 400.',
  schema: { type: 'string' },
} as const

const errorResponse = (description: string) => ({
  description, content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
})

const CHANGES_RESPONSES = {
  200: { description: 'A page of changes.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ChangesPage' } } } },
  400: errorResponse('`since` is not a cursor or an ISO date, or a numeric filter is not a number.'),
  503: errorResponse('The filter needs too much time. Use a more recent `since`.'),
}

export const openApiDocument = {
  openapi: '3.1.0',
  info: {
    title: `${APP_NAME} — Uruguay Procurement API`,
    version: '1.0.0',
    summary: 'Open data API for Uruguay government contracts, suppliers, buyers and spending analytics.',
    description: DESCRIPTION,
    contact: { name: 'Government Transparency Initiative', url: 'https://www.comprasestatales.gub.uy' },
    license: { name: 'Open Data', url: 'https://catalogodatos.gub.uy' },
  },
  servers: [
    { url: '/', description: 'This server (relative — works on whatever host serves these docs)' },
  ],
  tags: [
    { name: 'System', description: 'Service health.' },
    { name: 'Licitaciones', description: 'Open calls (llamados / tenders currently receiving offers): live list, detail, AI pliego summary and price benchmarks.' },
    { name: 'Contracts', description: 'Awarded procurement contracts / OCDS releases: list, detail and filter options.' },
    { name: 'Search', description: 'Cross-entity full-text search.' },
    { name: 'Suppliers', description: 'Companies awarded government contracts.' },
    { name: 'Buyers', description: 'Government entities that award contracts.' },
    { name: 'Analytics', description: 'Pre-computed rankings, anomalies, products and organism-group distributions.' },
    { name: 'Dashboard', description: 'Headline metrics and spending trends.' },
    { name: 'Catalog', description: 'SICE/CUBS article catalog used to categorise tenders and build alerts.' },
    { name: 'Account', description: 'Your alerts (watches), saved calls, preferences and API keys. Requires a write-scoped key or the web session.' },
    { name: 'Integration', description: 'Cursor "changes since" endpoints designed for Zapier-style polling triggers.' },
    { name: 'Contacts', description: 'Contact directories: suppliers (`/api/contacts`) and purchasing offices of public organisms (`/api/contactos`).' },
    { name: 'Investigations', description: 'Case files, daily notes, event spending and information requests, each one with its sources.' },
    { name: 'Parliament', description: 'Plenary sessions: AI summaries, votes and automatic captions.' },
    { name: 'Media', description: 'Newsletters, State advertising and YouTube channels about public affairs.' },
    assistantTag,
    { name: 'Webhooks', description: 'Subscribe HTTPS endpoints to receive push events (REST Hooks): tender.matched, anomaly.detected, award.created.' },
  ],
  paths: {
    ...readPaths,
    ...assistantPaths,

    '/api/health': {
      get: {
        tags: ['System'],
        summary: 'Health check',
        description: 'Returns a simple heartbeat so you can verify the API is reachable.',
        responses: {
          200: {
            description: 'Service is up.',
            content: {
              'application/json': {
                example: { success: true, message: 'API is working!', timestamp: '2026-07-15T20:15:00.000Z' },
              },
            },
          },
        },
      },
    },

    '/api/contracts': {
      get: {
        tags: ['Contracts'],
        summary: 'List / search contracts',
        description:
          'Paginated, filterable list of procurement contracts (OCDS releases). Combine `search` with any '
          + 'filters. For performance, deep pagination is capped at page 100 (higher returns **400**) and '
          + 'page size at 50.\n\n'
          + 'Array filters accept either a repeated key (`?buyers=A&buyers=B`) or a comma-separated value '
          + '(`?buyers=A,B`); values within one filter are OR-ed, and different filters are AND-ed.\n\n'
          + '**Commas inside a value:** many names contain one — e.g. `Administración Nacional de '
          + 'Combustible, Alcohol y Portland`. Escape it as `%2C` *before* URL-encoding the parameter '
          + '(so it reaches the API as `%2C`, i.e. `%252C` on the wire) and the value stays whole. '
          + 'A bare comma is still read as a separator, but for `buyers`, `suppliers` and `category` '
          + 'the unsplit value is also tried as an exact match, so an unescaped name still resolves.\n\n'
          + '**Name matching:** `buyers`, `suppliers` and `category` match **exactly** by default, because '
          + 'exact values are what `/api/contracts/filters` returns and only they can use an index. '
          + 'Partial matching is opt-in per value via a `*` wildcard: `Ministerio*` anchors at the start, '
          + '`*Ministerio` matches anywhere (slowest — no index). Values are escaped, so regex '
          + 'metacharacters are treated literally.',
        parameters: [
          { name: 'page', in: 'query', description: 'Page number (1-based). Above 100 returns 400.', schema: { type: 'integer', minimum: 1, maximum: 100, default: 1 } },
          { name: 'limit', in: 'query', description: 'Items per page.', schema: { type: 'integer', minimum: 1, maximum: 50, default: 25 } },
          { name: 'search', in: 'query', description: 'Free text over titles, descriptions, items, buyer & supplier names. Trimmed and capped at 120 characters.', schema: { type: 'string', maxLength: 120 }, example: 'relojes' },
          { name: 'year', in: 'query', description: 'Exact source year. Takes precedence over `yearFrom`/`yearTo`.', schema: { type: 'integer' }, example: 2026 },
          { name: 'yearFrom', in: 'query', description: 'Inclusive lower bound on source year. Ignored when `year` is set.', schema: { type: 'integer' } },
          { name: 'yearTo', in: 'query', description: 'Inclusive upper bound on source year. Ignored when `year` is set.', schema: { type: 'integer' } },
          { name: 'amountFrom', in: 'query', description: 'Min normalized amount (UYU), inclusive.', schema: { type: 'number' } },
          { name: 'amountTo', in: 'query', description: 'Max normalized amount (UYU), inclusive.', schema: { type: 'number' } },
          { name: 'status', in: 'query', description: 'Tender status. **Weak filter:** `tender.status` is absent from 69% of calls and from every award, and only ever holds `active` or `cancelled`. Repeat for multiple.', schema: { type: 'array', items: { type: 'string', enum: ['active', 'cancelled'] } }, style: 'form', explode: true },
          { name: 'suppliers', in: 'query', description: 'Supplier **name** or id. A bare 12-digit RUT matches every spelling the registry uses for it (`R/211203010017` and `R211203010017`); a full id matches only that record. Repeat for multiple.', schema: { type: 'array', items: { type: 'string' } }, style: 'form', explode: true, example: ['URBITEL SA'] },
          { name: 'supplierIds', in: 'query', description: 'Supplier id — the explicit, index-backed way to filter by supplier. A bare 12-digit RUT matches every spelling the registry uses for it; a full id matches only that record. OR-ed with `suppliers`. Repeat for multiple.', schema: { type: 'array', items: { type: 'string' } }, style: 'form', explode: true, example: ['211203010017'] },
          { name: 'buyers', in: 'query', description: 'Buyer name, or buyer id such as `12-1`. Repeat for multiple.', schema: { type: 'array', items: { type: 'string' } }, style: 'form', explode: true },
          { name: 'buyerIds', in: 'query', description: 'Buyer id. OR-ed with `buyers`. Repeat for multiple.', schema: { type: 'array', items: { type: 'string' } }, style: 'form', explode: true },
          { name: 'procurementMethodDetails', in: 'query', description: 'The real Uruguayan procedure name — **this is the field you want**. Exact match against a closed set; see `/api/contracts/filters` for the full list with counts. Null on ~69.3% of releases. Repeat for multiple.', schema: { type: 'array', items: { type: 'string', examples: ['Compra Directa', 'Licitación Abreviada', 'Concurso de Precios', 'Compra por Excepción', 'Licitación Pública'] } }, style: 'form', explode: true, example: ['Compra Directa'] },
          { name: 'procurementMethod', in: 'query', description: 'Legacy English OCDS enum. Coarse and rarely what you want — prefer `procurementMethodDetails`. Repeat for multiple.', schema: { type: 'array', items: { type: 'string', enum: ['open', 'direct', 'limited', 'selective'] } }, style: 'form', explode: true },
          { name: 'currency', in: 'query', description: 'Currency present on the release (matches `amount.currencies`). Case-insensitive. Repeat for multiple.', schema: { type: 'array', items: { type: 'string' } }, style: 'form', explode: true, example: ['USD'] },
          { name: 'category', in: 'query', description: 'Award item classification description. Exact description, index-backed; a `*` pattern reads the whole index and is slow on its own. Repeat for multiple.', schema: { type: 'array', items: { type: 'string' } }, style: 'form', explode: true },
          { name: 'minItems', in: 'query', description: 'Only releases with at least this many items (`amount.totalItems`).', schema: { type: 'integer', minimum: 1 } },
          { name: 'categoryId', in: 'query', description: 'Catalogue code of an awarded item. Exact, and safer than `category`. Find codes in `/api/analytics/products`. Repeat for multiple. With exactly one code, each row also carries `focusItem` (the matched line) and `compraId`.', schema: { type: 'array', items: { type: 'string' } }, style: 'form', explode: true, example: ['8172'] },
          { name: 'hasReiteracion', in: 'query', description: '`true`: only purchases that the organism repeated after the Court of Accounts objected to them. An unknown value answers 400.', schema: { type: 'string', enum: ['true', '1'] } },
          { name: 'ocids', in: 'query', description: 'Exact `ocid`. Repeat for multiple.', schema: { type: 'array', items: { type: 'string' } }, style: 'form', explode: true, example: ['ocds-yfs5dr-1396151'] },
          TAG_PARAMETER,
          { name: 'hasAmount', in: 'query', description: 'Only contracts with a calculated amount.', schema: { type: 'boolean' } },
          { name: 'sortBy', in: 'query', description: '`relevance` sorts by full-text score and only applies when `search` is present; without `search` it silently falls back to `date`. `totalAmount` is an alias for `amount`. An unknown value falls back to `date`. `itemUnitPrice` and `itemQuantity` need exactly one `categoryId`.', schema: { type: 'string', enum: ['date', 'year', 'status', 'ocid', 'title', 'buyer', 'supplier', 'amount', 'totalAmount', 'relevance', 'itemUnitPrice', 'itemQuantity'], default: 'date' } },
          { name: 'sortOrder', in: 'query', description: 'Ignored when `sortBy=relevance` (always highest score first).', schema: { type: 'string', enum: ['asc', 'desc'], default: 'desc' } },
          { name: 'slim', in: 'query', description: '`true`: return only the main fields of each contract, for a smaller answer.', schema: { type: 'string', enum: ['true'] } },
          { name: 'count', in: 'query', description: '`false`: skip the count. It is faster and `total` can be null.', schema: { type: 'string', enum: ['false'] } },
        ],
        responses: {
          200: {
            description: 'A page of contracts.',
            content: {
              'application/json': {
                schema: okWrapper({
                  type: 'object',
                  properties: {
                    contracts: { type: 'array', items: { $ref: '#/components/schemas/Contract' } },
                    pagination: { $ref: '#/components/schemas/CursorPagination' },
                    meta: { $ref: '#/components/schemas/QueryMeta' },
                  },
                }),
              },
            },
          },
          400: { $ref: '#/components/responses/BadRequest' },
          429: { $ref: '#/components/responses/RateLimited' },
        },
      },
    },

    '/api/contracts/stats': {
      get: {
        tags: ['Contracts'],
        summary: 'Summary statistics for a filter set',
        description:
          'Aggregate summary of the contracts matching a filter set. Accepts **exactly the same filter '
          + 'params as `/api/contracts`** (`search`, `year`, `yearFrom`/`yearTo`, `amountFrom`/`amountTo`, '
          + '`status`, `buyers`, `buyerIds`, `suppliers`, `supplierIds`, `procurementMethod`, '
          + '`procurementMethodDetails`, `currency`, `category`, `categoryId`, `minItems`, `tag`, `hasReiteracion`, `ocids`, `hasAmount`) and builds the '
          + 'match with the same code, so this always describes the same contracts the list returns. '
          + 'Pagination and sort params are accepted but ignored.\n\n'
          + '### Read this before using the numbers\n\n'
          + '**Unfiltered requests do not return value aggregates.** With no filters applied, '
          + '`totalValue`, `avgValue`, `currencies`, `topBuyers` and `topSuppliers` are `null`/empty and '
          + '`meta.unbounded` is `true`. This is deliberate, not a bug or a cache miss: the precomputed '
          + 'collections that could answer instantly are computed on a **different basis** than a live sum '
          + '(they disagree by ~100x on total spending, and count awards/items rather than releases). '
          + 'Serving those unfiltered while serving live sums for any filtered request would make the '
          + 'headline value jump ~100x on the first click. Apply at least one filter to get value '
          + 'aggregates. `count`, `byYear` counts and `medianValue` are still returned.\n\n'
          + '**`medianValue` is the figure to quote.** It is the *exact* median (not a sample or an '
          + 'interpolation), obtained by counting the matched set and seeking to the midpoint in '
          + '`amount.primaryAmount` index order. It **excludes amounts >= 5e10 UYU** '
          + '(`meta.medianExcludesAbove`): a handful of source records carry impossible quantities. '
          + 'The median is what actually describes a typical purchase.\n\n'
          + '**Sums leave the same records out.** `totalValue`, `avgValue`, `byYear` values and the top '
          + 'lists do not add an amount >= 5e10 UYU. `count` still includes those records, and '
          + '`excluded` reports how many there are and the amount left out.\n\n'
          + '**The sums do not subtract income.** A negative amount is money the agency receives, for '
          + 'example for a concession. `income` reports how many there are and their total.\n\n'
          + '**The sums do not add amendments.** An `awardUpdate` record repeats a purchase already in its '
          + 'award. `amendments` reports how many matched records are amendments with an amount.\n\n'
          + '**`avgValue` averages only contracts that have an amount** — it is not `totalValue / count`. '
          + 'Compare against `meta.countWithAmount`.\n\n'
          + '**A purchase can have several suppliers.** `topSuppliers` adds up what each supplier won, not '
          + 'the whole purchase. With a supplier filter, `totalValue`, `byYear` and `topBuyers` still '
          + 'describe the whole purchases, and `supplierShare` reports the part of the chosen suppliers.',
        parameters: [
          { name: 'search', in: 'query', schema: { type: 'string', maxLength: 120 }, example: 'relojes' },
          { name: 'year', in: 'query', schema: { type: 'integer' }, example: 2024 },
          { name: 'yearFrom', in: 'query', schema: { type: 'integer' } },
          { name: 'yearTo', in: 'query', schema: { type: 'integer' } },
          { name: 'amountFrom', in: 'query', schema: { type: 'number' } },
          { name: 'amountTo', in: 'query', schema: { type: 'number' } },
          { name: 'status', in: 'query', schema: { type: 'array', items: { type: 'string', enum: ['active', 'cancelled'] } }, style: 'form', explode: true },
          { name: 'suppliers', in: 'query', schema: { type: 'array', items: { type: 'string' } }, style: 'form', explode: true },
          { name: 'supplierIds', in: 'query', schema: { type: 'array', items: { type: 'string' } }, style: 'form', explode: true },
          { name: 'buyers', in: 'query', schema: { type: 'array', items: { type: 'string' } }, style: 'form', explode: true },
          { name: 'buyerIds', in: 'query', schema: { type: 'array', items: { type: 'string' } }, style: 'form', explode: true },
          { name: 'procurementMethodDetails', in: 'query', description: 'Matches call (`llamado-*`) releases only, which carry no amount: `totalValue` is 0 and `meta.countWithAmount` is 0. Use it to count calls by procedure, not to sum spend. See **Data quality** in the introduction.', schema: { type: 'array', items: { type: 'string' } }, style: 'form', explode: true, example: ['Compra Directa'] },
          { name: 'procurementMethod', in: 'query', schema: { type: 'array', items: { type: 'string' } }, style: 'form', explode: true },
          { name: 'currency', in: 'query', schema: { type: 'array', items: { type: 'string' } }, style: 'form', explode: true },
          { name: 'category', in: 'query', schema: { type: 'array', items: { type: 'string' } }, style: 'form', explode: true },
          { name: 'minItems', in: 'query', schema: { type: 'integer', minimum: 1 } },
          { name: 'categoryId', in: 'query', description: 'Catalogue code of an awarded item. Exact, and safer than `category`. Find codes in `/api/analytics/products`. Repeat for multiple.', schema: { type: 'array', items: { type: 'string' } }, style: 'form', explode: true, example: ['8172'] },
          { name: 'hasReiteracion', in: 'query', description: '`true`: only purchases that the organism repeated after the Court of Accounts objected to them. An unknown value answers 400.', schema: { type: 'string', enum: ['true', '1'] } },
          { name: 'ocids', in: 'query', description: 'Exact `ocid`. Repeat for multiple.', schema: { type: 'array', items: { type: 'string' } }, style: 'form', explode: true, example: ['ocds-yfs5dr-1396151'] },
          TAG_PARAMETER,
          { name: 'hasAmount', in: 'query', schema: { type: 'boolean' } },
        ],
        responses: {
          400: { $ref: '#/components/responses/BadRequest' },
          200: {
            description: 'Summary of the matched contracts.',
            content: {
              'application/json': {
                schema: okWrapper({ $ref: '#/components/schemas/ContractStats' }),
              },
            },
          },
          429: { $ref: '#/components/responses/RateLimited' },
          503: {
            description: 'The filter set was too broad to summarise within the time budget. Narrow the filters and retry.',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
          },
        },
      },
    },

    '/api/contracts/{id}': {
      get: {
        tags: ['Contracts'],
        summary: 'Get a contract by id',
        description: 'Look up a single contract by its OCDS **release id**, **ocid**, or Mongo **_id**. '
          + 'The response is enriched with `sourceUrl` and with computed `totalAmount`, `supplierCount`, '
          + '`itemCount` and `documentCount`.\n\n'
          + 'Note that `totalAmount` here is summed from award item unit values in their **original '
          + 'currencies**, so for a multi-currency release it is not directly comparable to '
          + '`amount.primaryAmount` (which is normalized to UYU). Prefer `amount.primaryAmount` for '
          + 'cross-contract comparison.',
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' }, example: 'adjudicacion-496833' },
        ],
        responses: {
          200: {
            description: 'The contract.',
            content: { 'application/json': { schema: okWrapper({ $ref: '#/components/schemas/ContractDetail' }) } },
          },
          400: { $ref: '#/components/responses/BadRequest' },
          404: { $ref: '#/components/responses/NotFound' },
        },
      },
    },

    '/api/contracts/filters': {
      get: {
        tags: ['Contracts'],
        summary: 'Available filter options',
        description: 'Option lists (with counts) for every contract filter: years, statuses, procurement '
          + 'methods, procurement method details, top buyers, top suppliers, currencies and amount bounds. '
          + 'Ideal for building filter UIs — the `value` of each option is exactly what `/api/contracts` '
          + 'expects back, which is also what lets those filters use an index.\n\n'
          + 'Takes no parameters. Most facets come from the precomputed `filter_data` collection, so counts '
          + 'lag the live collection slightly — `meta.lastUpdated` and `meta.sources` expose how stale each '
          + 'one is. `procurementMethodDetails` and `currencies` are not in `filter_data`; they are derived '
          + 'by a background scan refreshed every 6h (`meta.derivedFacets`), seeded from a 2026-07-17 scan '
          + 'so a cold process still serves correct values.\n\n'
          + '`statuses` covers only the calls that report one — see `meta.statusCoverage`.\n\n'
          + '`amountBounds` is derived from `amount.primaryAmount` via two index seeks and may be `null` if '
          + 'unavailable. **`amountBounds.max` is a genuine data outlier**, not a realistic contract value — '
          + 'it comes from a source record with a corrupt quantity. Using it as the top of a slider will '
          + 'produce a control where essentially every contract sits at the far left; pick a sane ceiling '
          + 'instead.',
        responses: {
          200: {
            description: 'Filter option groups. Each list is `[{ value, label, count }]`; `count` may be `null`.',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean', example: true },
                    data: {
                      type: 'object',
                      properties: {
                        years: { type: 'array', items: { $ref: '#/components/schemas/FilterOption' }, description: 'Source years above 2000, newest first.' },
                        statuses: { type: 'array', items: { $ref: '#/components/schemas/FilterOption' }, description: 'Only `active` and `cancelled` exist. Weak filter — see `meta.statusCoverage`.' },
                        procurementMethods: { type: 'array', items: { $ref: '#/components/schemas/FilterOption' }, description: 'Legacy English OCDS enum. Prefer `procurementMethodDetails`.' },
                        procurementMethodDetails: { type: 'array', items: { $ref: '#/components/schemas/FilterOption' }, description: 'The real Uruguayan procedure names, most common first (Compra Directa, Licitación Abreviada, Concurso de Precios, Compra por Excepción, Licitación Pública, …). 22 non-null values.' },
                        buyers: { type: 'array', items: { $ref: '#/components/schemas/FilterOption' }, description: 'Top buyers by contract count.' },
                        suppliers: { type: 'array', items: { $ref: '#/components/schemas/FilterOption' }, description: 'Top suppliers by contract count.' },
                        currencies: { type: 'array', items: { $ref: '#/components/schemas/FilterOption' }, description: 'Currencies actually present in `amount.currencies`, most common first. Dominated by UYU and USD.' },
                        amountBounds: {
                          type: ['object', 'null'],
                          description: 'Min/max of `amount.primaryAmount` (UYU) over releases with an amount > 0. `max` is a known data-quality outlier — do not use it as a UI slider ceiling.',
                          properties: {
                            min: { type: 'number', example: 0.01 },
                            max: { type: 'number', description: 'A corrupt source record, not a real contract value.' },
                          },
                        },
                      },
                    },
                    meta: { $ref: '#/components/schemas/FiltersMeta' },
                  },
                },
              },
            },
          },
          500: { description: 'Failed to fetch filter options.', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
        },
      },
    },

    '/api/search': {
      get: {
        tags: ['Search'],
        summary: 'Search contracts, suppliers and buyers',
        description: 'Case-insensitive substring search, built for typeaheads. Use `type` to restrict to '
          + 'one entity.\n\n'
          + '`q` is trimmed, collapsed and capped at **120 characters**, and escaped before it reaches the '
          + 'regex engine, so metacharacters match literally rather than as a pattern.\n\n'
          + 'A `q` shorter than **2 characters** (after trimming) returns **200** with empty result arrays '
          + 'rather than an error — the frontend types into this endpoint keystroke by keystroke and a 400 '
          + 'on the first character would be noise.\n\n'
          + 'Omitting `q` entirely returns **400** (`Search query is required`).\n\n'
          + '`contractsMatch` says how the `contracts` group was found. `word`: through the text '
          + 'index, on whole words, with the full phrase checked afterwards. `substring`: no whole word '
          + 'matched, so the text was looked for anywhere in the title, description, buyer or supplier name or '
          + 'ocid; an empty list with this value means nothing matches. `timeout`: that second pass hit '
          + 'its time limit, so an empty `contracts` does not prove there is no match. `suppliers` and '
          + '`buyers` are returned in every case.\n\n'
          + 'Only the response groups implied by `type` are present: `type=suppliers` returns just '
          + '`suppliers`, and so on. Results are capped per group by `limit` and are not ranked or '
          + 'paginated — this is a lookup, not the way to enumerate contracts. Use `/api/contracts` with '
          + '`search` and `sortBy=relevance` for that.',
        parameters: [
          { name: 'q', in: 'query', required: true, description: 'Search text. Required; under 2 characters yields empty results.', schema: { type: 'string', maxLength: 120 }, example: 'puertos' },
          { name: 'type', in: 'query', description: 'Which entities to search. Any unrecognised value returns an empty object.', schema: { type: 'string', enum: ['all', 'contracts', 'suppliers', 'buyers'], default: 'all' } },
          { name: 'limit', in: 'query', description: 'Max results **per group**. Out-of-range values are clamped.', schema: { type: 'integer', minimum: 1, maximum: 50, default: 10 } },
        ],
        responses: {
          200: {
            description: 'Grouped search results. Groups absent from `type` are omitted; a too-short `q` returns empty arrays.',
            content: {
              'application/json': {
                schema: okWrapper({
                  type: 'object',
                  properties: {
                    contracts: { type: 'array', items: { $ref: '#/components/schemas/SearchContractResult' } },
                    suppliers: { type: 'array', items: { $ref: '#/components/schemas/SupplierPattern' } },
                    buyers: { type: 'array', items: { $ref: '#/components/schemas/BuyerPattern' } },
                    contractsMatch: { type: 'string', enum: ['word', 'substring', 'timeout'], description: 'Present with the `contracts` group. See the endpoint description.' },
                  },
                }),
              },
            },
          },
          400: {
            description: '`q` is missing.',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
          },
          429: { $ref: '#/components/responses/RateLimited' },
          500: {
            description: 'Search failed for a reason other than the server time limit.',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
          },
        },
      },
    },

    '/api/suppliers': {
      get: {
        tags: ['Suppliers'],
        summary: 'List suppliers',
        description: 'Companies awarded contracts, ranked by total awarded value.',
        parameters: [
          { name: 'page', in: 'query', description: 'Page number (1-based).', schema: { type: 'integer', minimum: 1, default: 1 } },
          { name: 'limit', in: 'query', description: 'Items per page. A larger value is reduced to the maximum.', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
          { name: 'search', in: 'query', description: 'Name (every word, any order, case and accents do not matter) or 12-digit RUT.', schema: { type: 'string', maxLength: 120 }, example: 'antel' },
          { name: 'sortBy', in: 'query', schema: { type: 'string', enum: ['totalValue', 'totalContracts', 'buyerCount', 'avgContractValue', 'name'], default: 'totalValue' } },
          { name: 'sortOrder', in: 'query', schema: { type: 'string', enum: ['asc', 'desc'], default: 'desc' } },
          { name: 'categoria', in: 'query', description: 'Kind of supplier. An AI model assigned it from the name, so it can be wrong. Suppliers without a kind are left out.', schema: { type: 'string', enum: ['medio-tv', 'medio-radio', 'medio-prensa', 'medio-digital', 'medio-via-publica', 'agencia-publicidad', 'productora', 'organismo-publico', 'empresa', 'cooperativa', 'persona'] } },
          { name: 'dei', in: 'query', description: '`1`: only companies in the industrial registry of the Ministry of Industry (MIEM).', schema: { type: 'string', enum: ['1', 'true'] } },
          { name: 'tamano', in: 'query', description: 'Company size in the industrial registry. Only registered companies have it.', schema: { type: 'string', enum: ['micro', 'pequena', 'mediana', 'gran'] } },
          { name: 'departamento', in: 'query', description: 'Department in the industrial registry. Exact name, case-insensitive.', schema: { type: 'string' }, example: 'MONTEVIDEO' },
        ],
        responses: {
          200: {
            description: 'A page of suppliers.',
            content: {
              'application/json': {
                schema: okWrapper({
                  type: 'object',
                  properties: {
                    suppliers: { type: 'array', items: { $ref: '#/components/schemas/SupplierPattern' } },
                    pagination: { $ref: '#/components/schemas/Pagination' },
                  },
                }),
              },
            },
          },
        },
      },
    },

    '/api/suppliers/{id}': {
      get: {
        tags: ['Suppliers'],
        summary: 'Get a supplier with recent contracts',
        parameters: [{ name: 'id', in: 'path', required: true, description: 'Supplier id (RUT-based), or the 12-digit RUT alone. Some RUTs have two records (`R/…` until 2025, `R…` since then): an exact id returns that record, a bare RUT returns the one with more contracts, and `otherRecords` lists the rest. `combined` adds up every record of the RUT: use it for the total of the company.', schema: { type: 'string' }, example: '213300470015' }],
        responses: {
          200: { description: 'Supplier profile + up to 10 recent contracts.', content: { 'application/json': { schema: okWrapper({ type: 'object', properties: { supplier: { $ref: '#/components/schemas/SupplierPattern' }, otherRecords: { type: 'array', description: 'Other records of the same RUT. Their totals are not part of `supplier`.', items: { type: 'object', properties: { supplierId: { type: 'string' }, totalContracts: { type: 'integer' }, totalValue: { type: 'number' }, years: { type: 'array', items: { type: 'integer' } } } } }, combined: { type: 'object', description: 'The whole company: the sum of every record of the RUT.', properties: { canonicalId: { type: 'string', description: 'Id of the indexed page.' }, supplierIds: { type: 'array', items: { type: 'string' } }, totalContracts: { type: 'integer' }, totalValue: { type: 'number' }, avgContractValue: { type: 'number' }, years: { type: 'array', items: { type: 'integer' } }, yearCount: { type: 'integer' }, buyerCount: { type: 'integer' }, directAwardCount: { type: 'integer' }, tenderAwardCount: { type: 'integer' }, onlyDirectAward: { type: 'boolean' } } }, recentContracts: { type: 'array', items: { $ref: '#/components/schemas/Contract' } }, meta: { type: 'object' } } }) } } },
          404: { $ref: '#/components/responses/NotFound' },
        },
      },
    },

    '/api/suppliers/autocomplete': {
      get: {
        tags: ['Suppliers'],
        summary: 'Supplier autocomplete',
        description: 'Lightweight `{ value, label }` list for typeaheads, ordered by total value.',
        parameters: [
          { name: 'search', in: 'query', description: 'Name or 12-digit RUT.', schema: { type: 'string', maxLength: 120 }, example: 'antel' },
          { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 50, default: 10 } },
          { name: 'ids', in: 'query', description: 'Supplier ids separated with commas, at most 100, to get their names. `search` and `limit` do not apply.', schema: { type: 'string' }, example: 'R/211003420017' },
        ],
        responses: {
          200: {
            description: 'Autocomplete suggestions.',
            content: {
              'application/json': {
                schema: okWrapper({ type: 'array', items: { type: 'object', properties: { value: { type: 'string' }, label: { type: 'string' }, meta: { type: 'object' } } } }),
              },
            },
          },
        },
      },
    },

    '/api/buyers': {
      get: {
        tags: ['Buyers'],
        summary: 'List buyers',
        description: 'Government entities, ranked by total spending.',
        parameters: [
          { name: 'page', in: 'query', description: 'Page number (1-based).', schema: { type: 'integer', minimum: 1, default: 1 } },
          { name: 'limit', in: 'query', description: 'Items per page. A larger value is reduced to the maximum.', schema: { type: 'integer', minimum: 1, maximum: 1000, default: 20 } },
          { name: 'search', in: 'query', description: 'Name, ministry or acronym (`ANTEL`, `ASSE`).', schema: { type: 'string', maxLength: 120 }, example: 'ANTEL' },
          { name: 'sortBy', in: 'query', schema: { type: 'string', enum: ['totalSpending', 'totalContracts', 'name'], default: 'totalSpending' } },
          { name: 'sortOrder', in: 'query', schema: { type: 'string', enum: ['asc', 'desc'], default: 'desc' } },
        ],
        responses: {
          200: {
            description: 'A page of buyers.',
            content: {
              'application/json': {
                schema: okWrapper({
                  type: 'object',
                  properties: {
                    buyers: { type: 'array', items: { $ref: '#/components/schemas/BuyerPattern' } },
                    pagination: { $ref: '#/components/schemas/Pagination' },
                  },
                }),
              },
            },
          },
        },
      },
    },

    '/api/buyers/{id}': {
      get: {
        tags: ['Buyers'],
        summary: 'Get a buyer profile',
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' }, example: '98-1' },
        ],
        responses: {
          200: { description: 'Buyer profile: totals, years and first and last award dates.', content: { 'application/json': { schema: { $ref: '#/components/schemas/BuyerDetail' } } } },
          404: { $ref: '#/components/responses/NotFound' },
        },
      },
    },

    '/api/analytics/anomalies': {
      get: {
        tags: ['Analytics'],
        summary: 'List detected anomalies',
        description: 'Unit prices far above the usual price of the same article, unit and currency. An AI model then looks for an innocent explanation (`aiVerdict`). '
          + '**`ai=unexplained` is the useful view**: the rest has a likely explanation, often a data-entry error. An anomaly is a statistical signal, not proof of overpricing.\n\n'
          + '`supplier`, `buyer`, `rubroName` and `product` take exact values. **Repeat the key for more than one**: a comma is part of the value. `/api/analytics/anomalies/facets` lists the values.',
        parameters: [
          { name: 'page', in: 'query', description: 'Page number (1-based).', schema: { type: 'integer', minimum: 1, maximum: 1000, default: 1 } },
          { name: 'limit', in: 'query', description: 'Items per page. A larger value is reduced to the maximum.', schema: { type: 'integer', minimum: 1, maximum: 200, default: 20 } },
          { name: 'type', in: 'query', schema: { type: 'string', enum: ['price_spike', 'unusual_supplier', 'high_frequency', 'suspicious_amount', 'outlier_quantity'] } },
          { name: 'severity', in: 'query', schema: { type: 'string', enum: ['low', 'medium', 'high', 'critical'] } },
          { name: 'ai', in: 'query', description: 'Result of the AI review. `scored`: any result. `unscored`: not reviewed yet.', schema: { type: 'string', enum: ['unexplained', 'explainable', 'uncertain', 'scored', 'unscored'] } },
          { name: 'category', in: 'query', description: 'Reason that the AI review gave. Repeat or separate with commas for multiple. An unknown value is ignored.', schema: { type: 'array', items: { type: 'string', enum: ['cantidad-baja', 'producto-distinto', 'marca-especializado', 'urgencia', 'servicio-incluido', 'error-carga', 'moneda-erronea', 'sin-explicacion', 'otro'] } }, style: 'form', explode: true },
          { name: 'supplier', in: 'query', description: 'Exact supplier **name**. Anomalies do not carry the RUT.', schema: { type: 'array', items: { type: 'string' } }, style: 'form', explode: true },
          { name: 'buyer', in: 'query', description: 'Exact buyer **name**.', schema: { type: 'array', items: { type: 'string' } }, style: 'form', explode: true, example: ['Hospital Español'] },
          { name: 'product', in: 'query', description: 'Catalogue code of the article.', schema: { type: 'array', items: { type: 'string' } }, style: 'form', explode: true, example: ['24347'] },
          { name: 'rubroName', in: 'query', description: 'Exact name of the top-level catalogue branch.', schema: { type: 'array', items: { type: 'string' } }, style: 'form', explode: true, example: ['MATERIALES Y SUMINISTROS'] },
          { name: 'rubro', in: 'query', description: 'Catalogue branch token (`F3`, `SF3.7`, `C3.7.1`). It matches everything below it. See `/api/categories`.', schema: { type: 'string' }, example: 'F3' },
          { name: 'year', in: 'query', description: 'Year of the contract.', schema: { type: 'integer' }, example: 2025 },
          { name: 'currency', in: 'query', description: 'Currency of the unit price. Set it before you sort by price: prices are not converted.', schema: { type: 'string' }, example: 'UYU' },
          { name: 'minZ', in: 'query', description: 'Minimum distance to the usual price (`metadata.zScore`).', schema: { type: 'number' }, example: 25 },
          { name: 'releaseId', in: 'query', description: 'Anomalies of one contract.', schema: { type: 'string' }, example: 'adjudicacion-1260921' },
          { name: 'sortBy', in: 'query', description: '`createdAt` and `firstDetectedAt`: when the site found it. `sourceDate`: date of the purchase. `amount` is an alias of `detectedValue`, the unit price. `divergence` is an alias of `zScore`.', schema: { type: 'string', enum: ['createdAt', 'firstDetectedAt', 'sourceDate', 'confidence', 'severity', 'severityRank', 'detectedValue', 'amount', 'divergence', 'zScore'], default: 'createdAt' } },
          { name: 'sortOrder', in: 'query', schema: { type: 'string', enum: ['asc', 'desc'], default: 'desc' } },
        ],
        responses: {
          400: { $ref: '#/components/responses/BadRequest' },
          200: {
            description: 'A page of anomalies.',
            content: {
              'application/json': {
                schema: okWrapper({ type: 'object', properties: { anomalies: { type: 'array', items: { $ref: '#/components/schemas/Anomaly' } }, pagination: { $ref: '#/components/schemas/Pagination' }, triage: { type: 'object', properties: { pending: { type: 'integer', description: 'Anomalies that the AI has not reviewed yet.' } } } } }),
              },
            },
          },
        },
      },
    },

    '/api/analytics/anomalies/stats': {
      get: {
        tags: ['Analytics'],
        summary: 'Anomaly statistics',
        description: 'Summary counts, severity/type distributions, 7-day trend and confidence stats.',
        responses: { 200: { description: 'Aggregated anomaly stats.', content: { 'application/json': { schema: okWrapper({ type: 'object' }) } } } },
      },
    },

    '/api/analytics/anomalies/{id}': {
      get: {
        tags: ['Analytics'],
        summary: 'Get an anomaly with context',
        description: 'Returns the anomaly, its related contract, and up to 5 related anomalies.',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          200: { description: 'Anomaly detail.', content: { 'application/json': { schema: okWrapper({ type: 'object', properties: { anomaly: { $ref: '#/components/schemas/Anomaly' }, contract: { $ref: '#/components/schemas/Contract' }, relatedAnomalies: { type: 'array', items: { $ref: '#/components/schemas/Anomaly' } } } }) } } },
          400: errorResponse('The id is not valid.'),
          404: { $ref: '#/components/responses/NotFound' },
        },
      },
    },

    '/api/analytics/category-distribution': {
      get: {
        tags: ['Analytics'],
        summary: 'Spending by category',
        parameters: [
          { name: 'year', in: 'query', description: 'Default: all time. A year without data returns an error.', schema: { type: 'integer' }, example: 2024 },
          { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 15 } },
        ],
        responses: { 400: { $ref: '#/components/responses/BadRequest' }, 200: { description: 'Category distribution.', content: { 'application/json': { schema: okWrapper({ type: 'array', items: { $ref: '#/components/schemas/CategoryDistribution' } }) } } } },
      },
    },

    '/api/analytics/top-buyers': {
      get: {
        tags: ['Analytics'],
        summary: 'Top buyers',
        parameters: [
          { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 10 } },
          { name: 'year', in: 'query', description: 'Default: all time. A year without data returns an error.', schema: { type: 'integer' }, example: 2024 },
        ],
        responses: { 400: { $ref: '#/components/responses/BadRequest' }, 200: { description: 'Ranked buyers.', content: { 'application/json': { schema: okWrapper({ type: 'array', items: { $ref: '#/components/schemas/TopEntity' } }) } } } },
      },
    },

    '/api/analytics/top-suppliers': {
      get: {
        tags: ['Analytics'],
        summary: 'Top suppliers',
        parameters: [
          { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 10 } },
          { name: 'year', in: 'query', description: 'Default: all time. A year without data returns an error.', schema: { type: 'integer' }, example: 2024 },
        ],
        responses: { 400: { $ref: '#/components/responses/BadRequest' }, 200: { description: 'Ranked suppliers.', content: { 'application/json': { schema: okWrapper({ type: 'array', items: { $ref: '#/components/schemas/TopEntity' } }) } } } },
      },
    },

    '/api/dashboard/metrics': {
      get: {
        tags: ['Dashboard'],
        summary: 'Headline metrics',
        description: 'Pre-computed totals: contracts, spending, suppliers, buyers, average contract value, '
          + 'year-over-year growth and recent anomalies.',
        responses: { 200: { description: 'Dashboard metrics.', content: { 'application/json': { schema: okWrapper({ $ref: '#/components/schemas/DashboardMetrics' }) } } } },
      },
    },

    '/api/dashboard/spending-trends': {
      get: {
        tags: ['Dashboard'],
        summary: 'Spending over time',
        parameters: [
          { name: 'years', in: 'query', description: 'Year or repeated years to include.', schema: { type: 'array', items: { type: 'integer' } }, style: 'form', explode: true },
          { name: 'groupBy', in: 'query', schema: { type: 'string', enum: ['year', 'month'], default: 'year' } },
        ],
        responses: { 400: { $ref: '#/components/responses/BadRequest' }, 200: { description: 'Time series of spending.', content: { 'application/json': { schema: okWrapper({ type: 'array', items: { $ref: '#/components/schemas/SpendingTrendPoint' } }) } } } },
      },
    },

    // ---- Licitaciones (open calls / llamados) ----
    '/api/open-calls': {
      get: {
        tags: ['Licitaciones'],
        summary: 'List open calls (live tenders)',
        description: 'Paginated list of tenders currently receiving offers (`status` open/clarification/amended by '
          + 'default). Filter by category (SICE/OCDS classification id), buyer id, procedure and keyword; sort by '
          + 'deadline or newest. Keyed on `compraId`. For a machine poller that wants only what is new since last '
          + 'run, prefer `/api/v1/tenders/changes`.',
        parameters: [
          { name: 'status', in: 'query', description: 'Repeatable. Defaults to the live set (open, clarification, amended). Pass `all` for every status, also with a past deadline.', schema: { type: 'array', items: { type: 'string', enum: ['open', 'clarification', 'amended', 'closed', 'awarded', 'cancelled', 'all'] } }, style: 'form', explode: true },
          { name: 'category', in: 'query', description: 'SICE/OCDS classification id(s) — matches `classificationSet`. Repeatable.', schema: { type: 'array', items: { type: 'string' } }, style: 'form', explode: true },
          { name: 'buyer', in: 'query', description: 'Buyer id(s) — matches `buyer.id`. Repeatable.', schema: { type: 'array', items: { type: 'string' } }, style: 'form', explode: true },
          { name: 'method', in: 'query', description: 'procurementMethodDetails value(s). Repeatable.', schema: { type: 'array', items: { type: 'string' } }, style: 'form', explode: true, example: ['Licitación Abreviada'] },
          { name: 'q', in: 'query', description: 'Keyword over the call text (normalized, ≤120 chars).', schema: { type: 'string', maxLength: 120 } },
          { name: 'endsBefore', in: 'query', description: 'Only calls whose reception deadline (`tenderPeriod.endDate`) is on or before this date. A date without a time includes the whole day.', schema: { type: 'string', format: 'date' } },
          { name: 'includeExpired', in: 'query', description: '`1`: also calls whose deadline passed. By default they are hidden, even when their status is still `open`.', schema: { type: 'string', enum: ['1', 'true'] } },
          { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 200, default: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 50, default: 24 } },
          { name: 'sort', in: 'query', schema: { type: 'string', enum: ['deadline', 'newest'], default: 'deadline' } },
        ],
        responses: {
          200: {
            description: 'A page of open calls.',
            content: { 'application/json': { schema: okWrapper({ type: 'object', properties: { calls: { type: 'array', items: { $ref: '#/components/schemas/OpenCall' } }, pagination: { $ref: '#/components/schemas/HasMorePagination' } } }) } },
          },
          429: { $ref: '#/components/responses/RateLimited' },
        },
      },
    },
    '/api/open-calls/{compraId}': {
      get: {
        tags: ['Licitaciones'],
        summary: 'Get an open call',
        parameters: [{ name: 'compraId', in: 'path', required: true, schema: { type: 'string' }, example: '1352393' }],
        responses: {
          200: { description: 'The open call, enriched with `sourceUrl` and `savedByMe`.', content: { 'application/json': { schema: okWrapper({ $ref: '#/components/schemas/OpenCall' }) } } },
          404: { $ref: '#/components/responses/NotFound' },
        },
      },
    },
    '/api/open-calls/{compraId}/summary': {
      get: {
        tags: ['Licitaciones'],
        summary: 'AI pliego summary',
        description: 'A cached, advisory AI summary of the tender documents (objeto, key requirements, deadlines, '
          + 'guarantees, evaluation criteria). **Advisory only** — always defer to the official pliego and the OCDS '
          + '`tenderPeriod` for real deadlines. Returns `{available:false, hasPliego}` when no summary exists yet.',
        parameters: [{ name: 'compraId', in: 'path', required: true, schema: { type: 'string' }, example: '1352393' }],
        responses: { 200: { description: 'Summary (or availability flag).', content: { 'application/json': { schema: okWrapper({ $ref: '#/components/schemas/OpenCallSummary' }) } } }, 404: { $ref: '#/components/responses/NotFound' } },
      },
    },
    '/api/open-calls/{compraId}/benchmarks': {
      get: {
        tags: ['Licitaciones'],
        summary: 'Price benchmarks for a call',
        description: 'Historical award-price context per rubro for the items in this call — percentiles (p25/p50/p75/p95) '
          + 'by currency and unit, from past awards of the same catalogue code.',
        parameters: [{ name: 'compraId', in: 'path', required: true, schema: { type: 'string' }, example: '1352393' }],
        responses: { 200: { description: 'Per-classification benchmarks.', content: { 'application/json': { schema: okWrapper({ type: 'object', properties: { benchmarks: { type: 'array', items: { $ref: '#/components/schemas/PriceBenchmark' } } } }) } } }, 404: { $ref: '#/components/responses/NotFound' } },
      },
    },

    // ---- Catalog ----
    '/api/categories': {
      get: {
        tags: ['Catalog'],
        summary: 'Browse / search the SICE article catalog',
        description: 'Four modes: no params → top-level familias; `?parent=<token>` → children of a rubro node; '
          + '`?q=<text>` → search rubros + articles; `?resolve=<tokens csv>` → resolve tokens to labels. '
          + 'The `token` of a node is what alerts store in `categories` and what `/api/open-calls?category=` expects.',
        parameters: [
          { name: 'parent', in: 'query', description: 'Token of the branch to open.', schema: { type: 'string' }, example: 'F3' },
          { name: 'q', in: 'query', description: 'Text in the branch or article name.', schema: { type: 'string', maxLength: 80 }, example: 'neumatico' },
          { name: 'resolve', in: 'query', description: 'Comma-separated tokens to resolve to labels, at most 400.', schema: { type: 'string' } },
          { name: 'limit', in: 'query', description: 'Maximum articles with `q`. Up to 20 branches come first, on top of this number.', schema: { type: 'integer', minimum: 1, maximum: 60, default: 30 } },
        ],
        responses: { 200: { description: 'Catalog nodes.', content: { 'application/json': { schema: okWrapper({ type: 'array', items: { $ref: '#/components/schemas/Category' } }) } } } },
      },
    },

    // ---- Analytics (previously undocumented) ----
    '/api/analytics/products': {
      get: {
        tags: ['Analytics'],
        summary: 'Product analytics by catalogue code',
        description: 'Total spending, contracts, buyers and suppliers of each catalogue code. For the buyers, the suppliers, the yearly series and the price range of one code use `/api/analytics/products/{code}`.',
        parameters: [
          { name: 'page', in: 'query', description: 'Page number (1-based).', schema: { type: 'integer', minimum: 1, maximum: 400, default: 1 } },
          { name: 'limit', in: 'query', description: 'Items per page. A larger value is reduced to the maximum.', schema: { type: 'integer', minimum: 1, maximum: 100, default: 25 } },
          { name: 'search', in: 'query', description: 'Words in the article name, or the exact catalogue code.', schema: { type: 'string', maxLength: 120 }, example: 'neumatico' },
          { name: 'sort', in: 'query', description: 'Most first. `spend` is the total in UYU.', schema: { type: 'string', enum: ['spend', 'lines', 'contracts', 'buyers', 'suppliers'], default: 'spend' } },
          { name: 'rubro', in: 'query', description: 'Catalogue branch token (`F3`, `SF3.7`, `C3.7.1`). It matches everything below it. See `/api/categories`.', schema: { type: 'string' }, example: 'F3' },
          { name: 'codes', in: 'query', description: 'Catalogue codes separated with commas, at most 100, to get their names. The other filters do not apply.', schema: { type: 'string' }, example: '10233,24347' },
        ],
        responses: { 200: { description: 'A page of product analytics.', content: { 'application/json': { schema: okWrapper({ type: 'object', properties: { products: { type: 'array', items: { $ref: '#/components/schemas/ProductAnalytics' } }, pagination: { $ref: '#/components/schemas/Pagination' }, meta: { type: 'object', properties: { sort: { type: 'string' }, totalProducts: { type: 'integer' } } } } }) } } } },
      },
    },
    '/api/analytics/products/{code}': {
      get: {
        tags: ['Analytics'],
        summary: 'One catalogue code with price baselines',
        parameters: [{ name: 'code', in: 'path', required: true, schema: { type: 'string' }, example: '10233' }],
        responses: { 200: { description: 'Product analytics + price baselines.', content: { 'application/json': { schema: okWrapper({ $ref: '#/components/schemas/ProductAnalytics' }) } } }, 404: { $ref: '#/components/responses/NotFound' } },
      },
    },
    '/api/analytics/provider-anomalies': {
      get: {
        tags: ['Analytics'],
        summary: 'Providers by unexplained-anomaly concentration',
        description: 'Cross-reference of providers against unexplained anomaly flags — flag count, per-currency overprice, '
          + 'worst z-score, captive-buyer signal. Precomputed daily.',
        parameters: [
          { name: 'page', in: 'query', description: 'Page number (1-based).', schema: { type: 'integer', minimum: 1, default: 1 } },
          { name: 'limit', in: 'query', description: 'Items per page. A larger value is reduced to the maximum.', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
          { name: 'sortBy', in: 'query', description: '`overprice` compares in pesos of today.', schema: { type: 'string', enum: ['flagCount', 'overprice', 'worstZ'], default: 'flagCount' } },
          { name: 'sortOrder', in: 'query', schema: { type: 'string', enum: ['asc', 'desc'], default: 'desc' } },
          { name: 'minFlags', in: 'query', description: 'Only providers with at least this many flags.', schema: { type: 'integer', minimum: 1 } },
          { name: 'rubro', in: 'query', description: 'Exact name of the top-level catalogue branch.', schema: { type: 'string' }, example: 'MATERIALES Y SUMINISTROS' },
          { name: 'currency', in: 'query', description: 'Only providers with a flag in this currency.', schema: { type: 'string' }, example: 'UYU' },
          { name: 'captive', in: 'query', description: '`true`: only providers whose flags all come from one buyer.', schema: { type: 'string', enum: ['true', '1'] } },
        ],
        responses: { 400: { $ref: '#/components/responses/BadRequest' }, 200: { description: 'Ranked providers + summary.', content: { 'application/json': { schema: okWrapper({ type: 'object', properties: { providers: { type: 'array', items: { $ref: '#/components/schemas/ProviderAnomaly' } }, pagination: { $ref: '#/components/schemas/Pagination' }, summary: { type: 'object', description: 'Totals of the whole list, without the filters.' } } }) } } } },
      },
    },
    '/api/analytics/provider-load-errors': {
      get: {
        tags: ['Analytics'],
        summary: 'Providers by data-load-error concentration',
        description: 'Cross-reference of providers/organisms against data-load-error flags (aiVerdict category error-carga / '
          + 'moneda-erronea) — error count, per-type split, per-currency mis-loaded amount, worst z-score, concentrated-agency '
          + 'signal. Precomputed daily. A load error is a data-entry mistake to report at the source, not corruption.',
        parameters: [
          { name: 'page', in: 'query', description: 'Page number (1-based).', schema: { type: 'integer', minimum: 1, default: 1 } },
          { name: 'limit', in: 'query', description: 'Items per page. A larger value is reduced to the maximum.', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
          { name: 'sortBy', in: 'query', description: '`overprice` compares in pesos of today.', schema: { type: 'string', enum: ['flagCount', 'overprice', 'worstZ'], default: 'flagCount' } },
          { name: 'sortOrder', in: 'query', schema: { type: 'string', enum: ['asc', 'desc'], default: 'desc' } },
          { name: 'minFlags', in: 'query', description: 'Only providers with at least this many flags.', schema: { type: 'integer', minimum: 1 } },
          { name: 'rubro', in: 'query', description: 'Exact name of the top-level catalogue branch.', schema: { type: 'string' }, example: 'MATERIALES Y SUMINISTROS' },
          { name: 'currency', in: 'query', description: 'Only providers with a flag in this currency.', schema: { type: 'string' }, example: 'UYU' },
          { name: 'captive', in: 'query', description: '`true`: only providers whose flags all come from one buyer.', schema: { type: 'string', enum: ['true', '1'] } },
        ],
        responses: { 400: { $ref: '#/components/responses/BadRequest' }, 200: { description: 'Ranked providers + summary.', content: { 'application/json': { schema: okWrapper({ type: 'object', properties: { providers: { type: 'array', items: { $ref: '#/components/schemas/ProviderLoadError' } }, pagination: { $ref: '#/components/schemas/Pagination' }, summary: { type: 'object', description: 'Totals of the whole list, without the filters.' } } }) } } } },
      },
    },
    '/api/analytics/organism-groups': {
      get: {
        tags: ['Analytics'],
        summary: 'Spending per organism group',
        description: 'Precomputed spending rollups per organism group (Intendencias, Ministerios, Salud, Entes, Educación).',
        responses: { 200: { description: 'Organism-group rollups.', content: { 'application/json': { schema: okWrapper({ type: 'object', properties: { groups: { type: 'array', items: { $ref: '#/components/schemas/OrganismGroup' } }, calculatedAt: { type: 'string', format: 'date-time' } } }) } } } },
      },
    },
    '/api/analytics/intendencias': {
      get: {
        tags: ['Analytics'],
        summary: 'Departmental (Intendencias) spending',
        description: 'Spending by departmental government (Intendencia). Corrupt-outlier caveats apply — see the data-quality note.',
        responses: { 200: { description: 'Per-Intendencia spending.', content: { 'application/json': { schema: okWrapper({ type: 'object', properties: { departments: { type: 'array', items: { $ref: '#/components/schemas/OrganismTotal' } }, byYear: { type: 'array', items: { $ref: '#/components/schemas/OrganismYear' } }, national: { type: 'object', properties: { total: { type: 'number' }, contracts: { type: 'integer' }, avgContract: { type: 'number' } } }, calculatedAt: { type: 'string', format: 'date-time' } } }) } } } },
      },
    },

    // ---- Account (require a write-scoped key or the web session) ----
    '/api/watches': {
      get: {
        tags: ['Account'],
        summary: 'List my alerts (watches)',
        security: [{ apiKeyHeader: [] }, { bearerAuth: [] }],
        responses: { 200: { description: 'Your watches, newest first.', content: { 'application/json': { schema: okWrapper({ type: 'array', items: { $ref: '#/components/schemas/Watch' } }) } } }, 401: { $ref: '#/components/responses/Unauthorized' }, 403: { $ref: '#/components/responses/Forbidden' } },
      },
      post: {
        tags: ['Account'],
        summary: 'Create an alert',
        description: 'Creates a rubro subscription. `categories` (SICE tokens) and `keywords` are OR-triggers; `buyers`, '
          + 'value range and `procurementMethods` are AND-refinements. Free-tier cap applies (409 when exceeded).',
        security: [{ apiKeyHeader: [] }, { bearerAuth: [] }],
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/WatchInput' } } } },
        responses: { 200: { description: 'The created watch.', content: { 'application/json': { schema: okWrapper({ $ref: '#/components/schemas/Watch' }) } } }, 400: { $ref: '#/components/responses/BadRequest' }, 401: { $ref: '#/components/responses/Unauthorized' }, 403: { $ref: '#/components/responses/Forbidden' }, 409: { description: 'Watch cap reached.', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } } },
      },
    },
    '/api/watches/{id}': {
      get: {
        tags: ['Account'],
        summary: 'Get one of my alerts',
        security: [{ apiKeyHeader: [] }, { bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 200: { description: 'The watch.', content: { 'application/json': { schema: okWrapper({ $ref: '#/components/schemas/Watch' }) } } }, 401: { $ref: '#/components/responses/Unauthorized' }, 404: { $ref: '#/components/responses/NotFound' } },
      },
      put: {
        tags: ['Account'],
        summary: 'Update an alert',
        security: [{ apiKeyHeader: [] }, { bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/WatchInput' } } } },
        responses: { 200: { description: 'The updated watch.', content: { 'application/json': { schema: okWrapper({ $ref: '#/components/schemas/Watch' }) } } }, 401: { $ref: '#/components/responses/Unauthorized' }, 403: { $ref: '#/components/responses/Forbidden' }, 404: { $ref: '#/components/responses/NotFound' } },
      },
      delete: {
        tags: ['Account'],
        summary: 'Delete an alert',
        security: [{ apiKeyHeader: [] }, { bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 200: { description: 'Deleted.', content: { 'application/json': { schema: { type: 'object', properties: { success: { type: 'boolean' } } } } } }, 401: { $ref: '#/components/responses/Unauthorized' }, 404: { $ref: '#/components/responses/NotFound' } },
      },
    },
    '/api/watches/test': {
      post: {
        tags: ['Account'],
        summary: 'Dry-run an alert against live calls',
        description: 'How many currently-open calls a draft watch would match right now (with a small sample). No watch is created.',
        security: [{ apiKeyHeader: [] }, { bearerAuth: [] }],
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/WatchInput' } } } },
        responses: { 200: { description: 'Match count + sample.', content: { 'application/json': { schema: okWrapper({ type: 'object', properties: { total: { type: 'integer' }, sample: { type: 'array', items: { type: 'object' } }, scanned: { type: 'integer' }, capped: { type: 'boolean' } } }) } } }, 401: { $ref: '#/components/responses/Unauthorized' }, 403: { $ref: '#/components/responses/Forbidden' } },
      },
    },
    '/api/saved-calls': {
      get: {
        tags: ['Account'],
        summary: 'List my saved calls',
        security: [{ apiKeyHeader: [] }, { bearerAuth: [] }],
        responses: { 200: { description: 'Bookmarked calls with a light summary.', content: { 'application/json': { schema: okWrapper({ type: 'array', items: { $ref: '#/components/schemas/SavedCall' } }) } } }, 401: { $ref: '#/components/responses/Unauthorized' } },
      },
      post: {
        tags: ['Account'],
        summary: 'Save (bookmark) a call',
        security: [{ apiKeyHeader: [] }, { bearerAuth: [] }],
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['compraId'], properties: { compraId: { type: 'string' }, note: { type: 'string', maxLength: 500 }, reminderDaysBefore: { type: 'integer', minimum: 1, maximum: 30 } } } } } },
        responses: { 200: { description: 'The saved-call record.', content: { 'application/json': { schema: okWrapper({ $ref: '#/components/schemas/SavedCall' }) } } }, 400: { $ref: '#/components/responses/BadRequest' }, 401: { $ref: '#/components/responses/Unauthorized' }, 403: { $ref: '#/components/responses/Forbidden' }, 404: { $ref: '#/components/responses/NotFound' } },
      },
    },
    '/api/saved-calls/{compraId}': {
      delete: {
        tags: ['Account'],
        summary: 'Remove a saved call',
        security: [{ apiKeyHeader: [] }, { bearerAuth: [] }],
        parameters: [{ name: 'compraId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 200: { description: 'Removed.', content: { 'application/json': { schema: { type: 'object', properties: { success: { type: 'boolean' } } } } } }, 401: { $ref: '#/components/responses/Unauthorized' } },
      },
    },
    '/api/convenios-marco/follows': {
      get: {
        tags: ['Account'],
        summary: 'List the framework agreements I follow',
        security: [{ apiKeyHeader: [] }, { bearerAuth: [] }],
        responses: { 200: { description: 'The `compraId` of each agreement.', content: { 'application/json': { schema: okWrapper({ type: 'object', properties: { compraIds: { type: 'array', items: { type: 'string' } }, emailOn: { type: 'boolean', description: 'False when the email notices of the account are off.' } } }) } } }, 401: { $ref: '#/components/responses/Unauthorized' } },
      },
      post: {
        tags: ['Account'],
        summary: 'Follow a framework agreement',
        description: 'Sends an email 90 and 30 days before the agreement expires, and when its expiry date changes.',
        security: [{ apiKeyHeader: [] }, { bearerAuth: [] }],
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['compraId'], properties: { compraId: { type: 'string' } } } } } },
        responses: { 200: { description: 'Followed.', content: { 'application/json': { schema: { type: 'object', properties: { success: { type: 'boolean' } } } } } }, 400: { $ref: '#/components/responses/BadRequest' }, 401: { $ref: '#/components/responses/Unauthorized' }, 403: { $ref: '#/components/responses/Forbidden' }, 404: { $ref: '#/components/responses/NotFound' } },
      },
    },
    '/api/convenios-marco/follows/{compraId}': {
      delete: {
        tags: ['Account'],
        summary: 'Stop following a framework agreement',
        security: [{ apiKeyHeader: [] }, { bearerAuth: [] }],
        parameters: [{ name: 'compraId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 200: { description: 'Removed.', content: { 'application/json': { schema: { type: 'object', properties: { success: { type: 'boolean' } } } } } }, 401: { $ref: '#/components/responses/Unauthorized' }, 403: { $ref: '#/components/responses/Forbidden' } },
      },
    },
    '/api/calendar': {
      get: {
        tags: ['Account'],
        summary: 'My upcoming deadlines',
        description: 'Union of saved calls and live calls matching my active watches, with their reception deadlines — ideal for a calendar/ICS integration.',
        security: [{ apiKeyHeader: [] }, { bearerAuth: [] }],
        responses: { 200: { description: 'Upcoming deadline items.', content: { 'application/json': { schema: okWrapper({ type: 'object', properties: { items: { type: 'array', items: { $ref: '#/components/schemas/CalendarItem' } } } }) } } }, 401: { $ref: '#/components/responses/Unauthorized' } },
      },
    },
    '/api/account/preferences': {
      get: {
        tags: ['Account'],
        summary: 'Get notification preferences',
        security: [{ apiKeyHeader: [] }, { bearerAuth: [] }],
        responses: { 200: { description: 'Email, locale and notification prefs.', content: { 'application/json': { schema: okWrapper({ $ref: '#/components/schemas/Preferences' }) } } }, 401: { $ref: '#/components/responses/Unauthorized' } },
      },
      put: {
        tags: ['Account'],
        summary: 'Update notification preferences',
        security: [{ apiKeyHeader: [] }, { bearerAuth: [] }],
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', properties: { enabled: { type: 'boolean' }, frequency: { type: 'string', enum: ['instant', 'daily'] }, locale: { type: 'string', enum: ['es', 'en'] } } } } } },
        responses: { 200: { description: 'Updated prefs.', content: { 'application/json': { schema: okWrapper({ $ref: '#/components/schemas/Preferences' }) } } }, 401: { $ref: '#/components/responses/Unauthorized' }, 403: { $ref: '#/components/responses/Forbidden' } },
      },
    },
    '/api/account/api-keys': {
      get: {
        tags: ['Account'],
        summary: 'List my API keys',
        description: 'Never returns the secret — only the public prefix and metadata. Session-authed (managed from the web page).',
        security: [{ apiKeyHeader: [] }, { bearerAuth: [] }],
        responses: { 200: { description: 'Your active keys.', content: { 'application/json': { schema: okWrapper({ type: 'array', items: { $ref: '#/components/schemas/ApiKey' } }) } } }, 401: { $ref: '#/components/responses/Unauthorized' } },
      },
      post: {
        tags: ['Account'],
        summary: 'Create an API key',
        description: 'Returns the full secret **once**. Store it immediately — only its hash is kept.',
        security: [{ apiKeyHeader: [] }, { bearerAuth: [] }],
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['label'], properties: { label: { type: 'string', maxLength: 60 }, scopes: { type: 'array', items: { type: 'string', enum: ['read', 'write'] } } } } } } },
        responses: { 200: { description: 'The new key incl. the one-time `token`.', content: { 'application/json': { schema: okWrapper({ $ref: '#/components/schemas/ApiKeyCreated' }) } } }, 400: { $ref: '#/components/responses/BadRequest' }, 401: { $ref: '#/components/responses/Unauthorized' }, 409: { description: 'Key cap reached.', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } } },
      },
    },
    '/api/account/api-keys/{id}': {
      delete: {
        tags: ['Account'],
        summary: 'Revoke an API key',
        security: [{ apiKeyHeader: [] }, { bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 200: { description: 'Revoked.', content: { 'application/json': { schema: { type: 'object', properties: { success: { type: 'boolean' } } } } } }, 401: { $ref: '#/components/responses/Unauthorized' }, 404: { $ref: '#/components/responses/NotFound' } },
      },
    },

    // ---- Integration: cursor "changes since" feeds (Zapier-style polling) ----
    '/api/v1/tenders/changes': {
      get: {
        tags: ['Integration'],
        summary: 'New/updated tenders since a cursor',
        description: 'Open calls in the order this site first saw them, newest first in each page. Without '
          + '`since` you get the most recent page and a cursor to start from. Store `nextCursor` and pass it back '
          + 'as `since` to get only the rows that arrived later. While `hasMore` is true, ask again at once. '
          + 'A row appears about 5 minutes after it arrives. An API key is optional but recommended (higher rate limit).',
        parameters: [
          SINCE_PARAM,
          { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 50, default: 25 } },
          { name: 'status', in: 'query', schema: { type: 'array', items: { type: 'string' } }, style: 'form', explode: true },
          { name: 'category', in: 'query', schema: { type: 'array', items: { type: 'string' } }, style: 'form', explode: true },
          { name: 'buyer', in: 'query', schema: { type: 'array', items: { type: 'string' } }, style: 'form', explode: true },
        ],
        responses: CHANGES_RESPONSES,
      },
    },
    '/api/v1/anomalies/changes': {
      get: {
        tags: ['Integration'],
        summary: 'New anomalies since a cursor',
        description: 'Anomalies in the order they were first detected. Works like `/api/v1/tenders/changes`. Filter '
          + 'by z-score, severity and amount to drive an "alert on suspicious contracts" trigger.',
        parameters: [
          SINCE_PARAM,
          { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 50, default: 25 } },
          { name: 'minZ', in: 'query', description: 'Minimum |z-score| (`metadata.zScore`).', schema: { type: 'number' } },
          { name: 'severity', in: 'query', schema: { type: 'string', enum: ['low', 'medium', 'high', 'critical'] } },
          { name: 'minAmount', in: 'query', description: 'Minimum `detectedValue`.', schema: { type: 'number' } },
          { name: 'currency', in: 'query', schema: { type: 'string' } },
          { name: 'category', in: 'query', description: 'Reason that the AI review gave. Repeat or separate with commas for multiple.', schema: { type: 'array', items: { type: 'string', enum: ['cantidad-baja', 'producto-distinto', 'marca-especializado', 'urgencia', 'servicio-incluido', 'error-carga', 'moneda-erronea', 'sin-explicacion', 'otro'] } }, style: 'form', explode: true },
        ],
        responses: CHANGES_RESPONSES,
      },
    },
    '/api/v1/awards/changes': {
      get: {
        tags: ['Integration'],
        summary: 'New awards since a cursor',
        description: 'Awards in the order this site stored them, which can differ from the award `date`. Works like '
          + '`/api/v1/tenders/changes`. Filter by supplier or buyer to power "notify when supplier Z wins".',
        parameters: [
          SINCE_PARAM,
          { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 50, default: 25 } },
          { name: 'supplierId', in: 'query', description: 'Supplier id or bare 12-digit RUT. Any spelling matches every spelling of the same supplier.', schema: { type: 'string' }, example: '211203010017' },
          { name: 'buyerId', in: 'query', schema: { type: 'string' } },
          { name: 'minAmount', in: 'query', description: 'Minimum `amount.primaryAmount` (UYU).', schema: { type: 'number' } },
        ],
        responses: CHANGES_RESPONSES,
      },
    },

    '/api/v1/prensa/changes': {
      get: {
        tags: ['Integration'],
        summary: 'New headlines since a cursor',
        description: 'Headlines in the order this site saw them, with the filters of `/api/prensa`. Works like `/api/v1/tenders/changes`. The site did not verify the content of any headline.',
        parameters: [
          SINCE_PARAM,
          { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 50, default: 25 } },
          ...pressFilters,
        ],
        responses: CHANGES_RESPONSES,
      },
    },

    // ---- Webhooks (REST Hooks) ----
    '/api/v1/webhooks': {
      get: {
        tags: ['Webhooks'],
        summary: 'List my webhook subscriptions',
        description: 'Never returns the signing `secret`.',
        security: [{ apiKeyHeader: [] }, { bearerAuth: [] }],
        responses: { 200: { description: 'Your subscriptions.', content: { 'application/json': { schema: okWrapper({ type: 'array', items: { $ref: '#/components/schemas/WebhookSubscription' } }) } } }, 401: { $ref: '#/components/responses/Unauthorized' }, 403: { $ref: '#/components/responses/Forbidden' } },
      },
      post: {
        tags: ['Webhooks'],
        summary: 'Subscribe a webhook',
        description: 'Register an HTTPS endpoint to receive push events. Returns the signing `secret` ONCE. Deliveries '
          + 'carry `X-GastosGub-Signature: sha256=<hmac(secret, rawBody)>`, plus `X-GastosGub-Event` and '
          + '`X-GastosGub-Delivery` headers — verify the HMAC to trust the payload. The URL must be public HTTPS '
          + '(private/loopback ranges are rejected). Failing endpoints back off, and are disabled after 24 hours of consecutive failures; a '
          + 'successful test event enables them again. `tender.matched` carries `sourceUrl`, the official page of the call; '
          + 'a call from outside the OCDS feed has `source` and a null `ocid`.',
        security: [{ apiKeyHeader: [] }, { bearerAuth: [] }],
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/WebhookInput' } } } },
        responses: { 200: { description: 'The subscription incl. the one-time `secret`.', content: { 'application/json': { schema: okWrapper({ $ref: '#/components/schemas/WebhookCreated' }) } } }, 400: { $ref: '#/components/responses/BadRequest' }, 401: { $ref: '#/components/responses/Unauthorized' }, 403: { $ref: '#/components/responses/Forbidden' }, 409: { description: 'Subscription cap reached.', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } } },
      },
    },
    '/api/v1/webhooks/{id}': {
      delete: {
        tags: ['Webhooks'],
        summary: 'Unsubscribe a webhook',
        security: [{ apiKeyHeader: [] }, { bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 200: { description: 'Unsubscribed.', content: { 'application/json': { schema: { type: 'object', properties: { success: { type: 'boolean' } } } } } }, 401: { $ref: '#/components/responses/Unauthorized' }, 404: { $ref: '#/components/responses/NotFound' } },
      },
    },
    '/api/v1/webhooks/{id}/test': {
      post: {
        tags: ['Webhooks'],
        summary: 'Send a test event',
        description: 'Delivers a signed sample `ping` event to the subscription URL so you can confirm your receiver. Does not persist a delivery. A successful test re-enables a disabled subscription.',
        security: [{ apiKeyHeader: [] }, { bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 200: { description: 'Delivery result.', content: { 'application/json': { schema: okWrapper({ type: 'object', properties: { ok: { type: 'boolean' }, status: { type: 'integer' } } }) } } }, 401: { $ref: '#/components/responses/Unauthorized' }, 404: { $ref: '#/components/responses/NotFound' } },
      },
    },
  },

  components: {
    securitySchemes: {
      apiKeyHeader: {
        type: 'apiKey',
        in: 'header',
        name: 'x-api-key',
        description: 'Your API key (gk_live_…). Create one at /app/api-keys. Optional on reads (raises the rate limit); required with the `write` scope on Account endpoints.',
      },
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        description: 'Send the API key as `Authorization: Bearer gk_live_…`. Equivalent to x-api-key.',
      },
    },
    responses: {
      BadRequest: { description: 'Invalid or missing parameters.', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
      Unauthorized: { description: 'Missing or invalid credentials (no session and no valid API key, or a revoked/malformed key).', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
      Forbidden: { description: 'Authenticated but not allowed — e.g. a read-only key used on a write endpoint (needs the `write` scope).', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
      NotFound: { description: 'Resource not found.', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
      RateLimited: { description: 'Too many requests — slow down and retry after ~60s.', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
    },
    schemas: {
      ...readSchemas,
      Error: {
        type: 'object',
        properties: {
          statusCode: { type: 'integer', example: 404 },
          statusMessage: { type: 'string', example: 'Contract not found' },
        },
      },
      Money: {
        type: 'object',
        properties: {
          amount: { type: 'number', example: 6600 },
          currency: { type: 'string', example: 'UYU' },
        },
      },
      Party: {
        type: 'object',
        properties: {
          id: { type: 'string', example: '217555220017' },
          name: { type: 'string', example: 'URBITEL SA' },
          roles: { type: 'array', items: { type: 'string' }, example: ['supplier'] },
        },
      },
      Award: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          title: { type: 'string' },
          status: { type: 'string', example: 'active' },
          date: { type: 'string', format: 'date-time' },
          suppliers: { type: 'array', items: { $ref: '#/components/schemas/Party' } },
          items: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: ['string', 'integer'], description: 'As published by the source, which mixes both types.' },
                description: { type: 'string', example: 'Reloj Citizen Quartz BI5051-51A' },
                quantity: { type: 'number', example: 5 },
                unit: {
                  type: 'object',
                  properties: {
                    id: { type: 'string' },
                    name: { type: 'string' },
                    value: { $ref: '#/components/schemas/Money' },
                  },
                },
              },
            },
          },
        },
      },
      Amount: {
        type: 'object',
        description: 'Calculated, multi-currency-aware totals for a release. Derived at ingest, not part '
          + 'of the source OCDS payload.\n\nOnly the fields below are contractual. Responses also carry '
          + 'assorted bookkeeping left by the amount calculator (`updatedAt`, `exchangeRateDate`, '
          + '`uyiExchangeRate`, `originalUYUAmount`, `hasConvertedAmounts`, `wasVersionUpdate`, '
          + '`previousAmount`); they are internal and may change without notice — do not build on them.',
        properties: {
          version: {
            type: 'integer',
            description: 'Internal bookkeeping: which revision of the amount calculator produced this '
              + 'object. Used by the ingest pipeline to find releases needing recalculation. Not part of '
              + 'the procurement data — ignore it.',
            example: 2,
          },
          totalAmounts: {
            type: 'object',
            description: 'Per-currency totals, keyed by currency code, before UYU normalization.',
            additionalProperties: { type: 'number' },
            example: { UYU: 15000, USD: 500 },
          },
          totalItems: { type: 'integer', example: 8 },
          currencies: { type: 'array', items: { type: 'string' }, description: 'Every currency appearing on the release. Filterable via `currency`.', example: ['UYU'] },
          hasAmounts: { type: 'boolean', description: 'Whether any amount could be calculated at all. Filterable via `hasAmount`.', example: true },
          primaryAmount: {
            type: 'number',
            description: 'Total normalized to UYU — the field used for amount sorting and filtering, and '
              + 'the only one comparable across contracts. On a small number of releases this is a corrupt '
              + 'source figure; see the Data quality note above.',
            example: 67930,
          },
          primaryCurrency: { type: 'string', example: 'UYU' },
        },
      },
      Contract: {
        type: 'object',
        description: 'A procurement contract (OCDS release).',
        properties: {
          id: { type: 'string', example: 'adjudicacion-496833' },
          ocid: { type: 'string', example: 'ocds-yfs5dr-496833' },
          sourceUrl: {
            type: ['string', 'null'],
            format: 'uri',
            description: 'The public government page for this purchase '
              + '(`https://www.comprasestatales.gub.uy/consultas/detalle/mostrar-llamado/1/id/{id_compra}`). '
              + 'Derived, not stored: `id_compra` is the `ocid` with its `ocds-<prefix>-` stripped. '
              + 'Derived from **ocid, not id** — on adjustment and cancellation releases the two differ and '
              + '`id` resolves to an unrelated contract (e.g. `ajuste_llamado-47064` has ocid '
              + '`ocds-yfs5dr-1356289`: `/id/1356289` is Compra Directa 1240/2026 while `/id/47064` is '
              + 'Compra Directa 1023/2005). `null` if the release has no usable ocid. Link here when '
              + 'displaying a contract so readers can verify any figure against the official source.',
            example: 'https://www.comprasestatales.gub.uy/consultas/detalle/mostrar-llamado/1/id/1352393',
          },
          date: { type: 'string', format: 'date-time', example: '2026-07-15T20:15:00.000Z' },
          tag: { type: 'array', items: { type: 'string' }, example: ['award'] },
          sourceYear: { type: 'integer', description: 'The reliable year field — prefer it over deriving a year from `date`.', example: 2026 },
          buyer: { $ref: '#/components/schemas/Party' },
          tender: {
            type: ['object', 'null'],
            description: 'Only on call releases. `null` on an award in the list endpoints.',
            properties: {
              title: { type: 'string', example: 'Compra de relojes institucionales' },
              description: { type: 'string' },
              status: { type: 'string', description: 'Absent from 69% of calls and from every award; only ever `active` or `cancelled`.', enum: ['active', 'cancelled'], example: 'active' },
              procurementMethod: { type: 'string', description: 'Legacy English OCDS enum. Prefer `procurementMethodDetails`.', example: 'direct' },
              procurementMethodDetails: { type: 'string', description: 'The real Uruguayan procedure name. On every call (`tag=tender`), never on an award.', example: 'Compra Directa' },
              procuringEntity: { $ref: '#/components/schemas/Party' },
            },
          },
          awards: { type: 'array', items: { $ref: '#/components/schemas/Award' } },
          amount: { $ref: '#/components/schemas/Amount' },
        },
      },
      SearchContractResult: {
        type: 'object',
        description: 'The trimmed contract projection returned by `/api/search` — enough to render a '
          + 'suggestion and link onward. Notably there is **no `amount`**: fetch `/api/contracts/{id}` for '
          + 'the full record.',
        properties: {
          _id: { type: 'string', description: 'Mongo document id. Accepted by `/api/contracts/{id}`.', example: '6894de0cfbc85dc56b8ca856' },
          id: { type: 'string', example: 'adjudicacion-496833' },
          ocid: { type: 'string', example: 'ocds-yfs5dr-496833' },
          sourceUrl: { type: ['string', 'null'], format: 'uri', description: 'Public government page for this purchase, derived from `ocid` (not `id`). See the Contract schema.', example: 'https://www.comprasestatales.gub.uy/consultas/detalle/mostrar-llamado/1/id/1352393' },
          date: { type: 'string', format: 'date-time' },
          tender: { type: 'object', properties: { title: { type: 'string' } } },
          buyer: { type: 'object', properties: { name: { type: 'string' } } },
        },
      },
      ContractDetail: {
        allOf: [
          { $ref: '#/components/schemas/Contract' },
          {
            type: 'object',
            description: 'Computed on read, only by `/api/contracts/{id}`.',
            properties: {
              totalAmount: {
                type: 'number',
                description: 'Sum of award item unit values in their **original currencies**, with no '
                  + 'conversion. For a single-currency release this matches the visible total; for a '
                  + 'multi-currency one it adds unlike units and is not meaningful. Use '
                  + '`amount.primaryAmount` to compare contracts.',
                example: 67930,
              },
              supplierCount: { type: 'integer', description: 'Total supplier entries across all awards (not de-duplicated).', example: 1 },
              itemCount: { type: 'integer', description: 'Total line items across all awards.', example: 2 },
              documentCount: { type: 'integer', description: 'Tender documents plus award documents.', example: 1 },
            },
          },
        ],
      },
      ContractStats: {
        type: 'object',
        description: 'Summary of the contracts matching a filter set. See the endpoint description for '
          + 'why value aggregates are null when unfiltered, and why `medianValue` is the figure to quote.',
        properties: {
          count: { type: 'integer', description: 'Matching contracts. Unfiltered, this is an estimate read from collection metadata.', example: 172962 },
          totalValue: {
            type: ['number', 'null'],
            description: 'Sum of `amount.primaryAmount` (UYU) over the matched set. **`null` when no '
              + 'filters are applied.** Leaves out amounts >= 5e10 UYU (see `excluded`), negative '
              + 'amounts (see `income`) and amendments (see `amendments`).',
            example: 216946306118,
          },
          avgValue: {
            type: ['number', 'null'],
            description: 'Mean over contracts that **have** an amount — not `totalValue / count`. `null` '
              + 'when unfiltered. A few large contracts pull it up; prefer `medianValue`.',
          },
          excluded: {
            type: 'object',
            description: 'Filtered only. Matched records with an impossible amount: in the list, not in the sums.',
            properties: { count: { type: 'integer', example: 1 }, value: { type: 'number', example: 392369350000 } },
          },
          income: {
            type: 'object',
            description: 'Filtered only. Matched records where the agency gets paid (negative amount): in the '
              + 'list, not in the sums. `value` is positive.',
            properties: { count: { type: 'integer', example: 38 }, value: { type: 'number' } },
          },
          amendments: {
            type: 'object',
            description: 'Filtered only. Matched amendments (`awardUpdate`) with an amount: in the list, not in the sums.',
            properties: { count: { type: 'integer', example: 12 }, value: { type: 'number' } },
          },
          medianValue: {
            type: ['number', 'null'],
            description: 'Exact median of `amount.primaryAmount` (UYU) over matched contracts with an '
              + 'amount > 0 and < 5e10, without amendments. Returned even when unfiltered. `null` if no '
              + 'contract in the set has a usable amount. **This is the honest "typical contract" figure:** '
              + 'half of all matched purchases are smaller than this.\n\nFor scale: across the whole '
              + 'collection the median is ~17,000 UYU. For `year=2024` the median is ~41,113 UYU while '
              + '`avgValue` is ~1,666,907 — the mean is **41x** the median, which is what the outlier '
              + 'records do to it.',
            example: 41113.1,
          },
          byYear: {
            type: 'array',
            description: 'Per-year buckets, ascending. When unfiltered these come from `filter_data` and '
              + 'carry `value: null`.',
            items: {
              type: 'object',
              properties: {
                year: { type: 'integer', example: 2024 },
                count: { type: 'integer', example: 172962 },
                value: { type: ['number', 'null'], description: 'Summed `amount.primaryAmount` for the year; `null` when unfiltered.' },
              },
            },
          },
          currencies: {
            type: 'array',
            description: 'Currency spread across the matched set, most common first (max 20). Empty when unfiltered.',
            items: {
              type: 'object',
              properties: {
                currency: { type: 'string', example: 'UYU' },
                count: { type: 'integer', example: 1294354 },
              },
            },
          },
          topBuyers: {
            type: 'array',
            description: 'Top 5 buyers by summed value. Empty when unfiltered.',
            items: { $ref: '#/components/schemas/NamedBucket' },
          },
          topSuppliers: {
            type: 'array',
            description: 'Top 5 suppliers by what each one won. Empty when unfiltered.',
            items: { $ref: '#/components/schemas/NamedBucket' },
          },
          supplierShare: {
            type: 'object',
            description: 'Only with a supplier filter without `*`. What the chosen suppliers won within the '
              + 'matched purchases. The other suppliers of a shared purchase are left out.',
            properties: {
              totalValue: { type: 'number' },
              byYear: { type: 'array', items: { type: 'object' } },
              topBuyers: { type: 'array', items: { $ref: '#/components/schemas/NamedBucket' } },
            },
          },
          meta: { $ref: '#/components/schemas/ContractStatsMeta' },
        },
      },
      NamedBucket: {
        type: 'object',
        properties: {
          id: { type: ['string', 'null'], description: 'Buyers only: the `buyer.id`.' },
          name: { type: 'string', example: 'Administración Nacional de Puertos' },
          value: { type: 'number', description: 'Summed `amount.primaryAmount` (UYU).' },
          count: { type: 'integer', description: 'Number of contributing releases.' },
        },
      },
      ContractStatsMeta: {
        type: 'object',
        description: 'Provenance for the numbers above. Which fields are present depends on `unbounded`.',
        properties: {
          unbounded: {
            type: 'boolean',
            description: '`true` when no filter was applied, meaning value aggregates were withheld. Apply '
              + 'a filter to get them.',
            example: false,
          },
          executionTimeMs: { type: 'integer', description: 'Always present.', example: 2900 },
          note: { type: 'string', description: 'Unbounded only — explains why value aggregates are null.' },
          degraded: { type: 'boolean', description: 'Present and `true` when the filter is too broad to total. `totalValue` and `avgValue` are `null`.' },
          complete: { type: 'boolean', description: '`false` when a figure is `null` because reading it took too long. A later request may have it.' },
          cached: { type: 'boolean', description: 'Present and `true` when the figures come from the cache.' },
          cachedAt: { type: 'integer', description: 'With `cached` only — when they were computed, as epoch milliseconds.' },
          countSource: { type: 'string', description: 'Unbounded only.', enum: ['estimatedDocumentCount', 'releases'] },
          byYearSource: { type: 'string', description: 'Unbounded only.', enum: ['filter_data'] },
          byYearAsOf: { type: ['string', 'null'], format: 'date-time', description: 'Unbounded only — when the `filter_data` year counts were last refreshed.' },
          medianSource: { type: 'string', description: 'Unbounded only. `exact` means a real median, not a sample.', enum: ['exact'] },
          medianExcludesAbove: {
            type: 'number',
            description: 'Unbounded only. Amounts at or above this UYU threshold were excluded from '
              + '`medianValue` as corrupt source records. The same threshold is applied to the filtered '
              + 'median even though this field is not echoed there.',
            example: 100000000000,
          },
          countWithAmount: { type: 'integer', description: 'Filtered only — how many matched contracts have an amount that the sums add, i.e. the denominator behind `avgValue`.' },
          avgValueBasis: { type: 'string', description: 'Filtered only.', example: 'contracts with a recorded amount' },
          topSuppliersValueBasis: { type: 'string', description: 'Filtered only.', example: 'each supplier adds up its own awards, not the whole purchase' },
        },
      },
      FiltersMeta: {
        type: 'object',
        description: 'Freshness and provenance for each facet — surfaced so a UI can label counts by age '
          + 'rather than imply they are live.',
        properties: {
          precomputed: { type: 'boolean', example: true },
          lastUpdated: { type: ['integer', 'null'], description: 'Newest `filter_data` refresh across all facets, as an epoch milliseconds value.' },
          statusCoverage: {
            type: 'object',
            description: 'Why `status` is a weak filter.',
            properties: {
              populated: { type: 'integer', example: 193130 },
              total: { type: 'integer', example: 2240499 },
              nullRatio: { type: ['number', 'null'], example: 0.9138 },
              note: { type: 'string' },
            },
          },
          derivedFacets: {
            type: 'object',
            description: 'State of the background scan behind `procurementMethodDetails` and `currencies`.',
            properties: {
              source: { type: 'string', enum: ['seed', 'live'], description: '`seed` means the point-in-time fallback is being served; a refresh runs behind the request.' },
              computedAt: { type: ['integer', 'null'], description: 'Epoch milliseconds of the last successful refresh, or null if never.' },
              refreshing: { type: 'boolean' },
              note: { type: 'string' },
            },
          },
          amountBoundsNote: { type: 'string', example: 'Derived via index seeks. Max reflects a known data-quality outlier in amount.primaryAmount.' },
          sources: {
            type: 'object',
            description: 'Per-`filter_data`-type freshness, keyed by facet name.',
            additionalProperties: {
              type: 'object',
              properties: {
                lastUpdated: { type: 'string', format: 'date-time' },
                generatedFromReleases: { type: 'integer' },
                optionCount: { type: 'integer' },
              },
            },
          },
          executionTimeMs: { type: 'integer' },
        },
      },
      SupplierPattern: {
        type: 'object',
        properties: {
          supplierId: { type: 'string', example: '217555220017' },
          name: { type: 'string', example: 'URBITEL SA' },
          totalContracts: { type: 'integer', example: 12 },
          totalValue: { type: 'number', example: 4520000 },
          avgContractValue: { type: 'number' },
          directAwardCount: { type: 'integer' },
          tenderAwardCount: { type: 'integer' },
          onlyDirectAward: { type: 'boolean' },
          buyerCount: { type: 'integer' },
          years: { type: 'array', items: { type: 'integer' } },
          category: { type: 'string', description: 'Kind of supplier, assigned by an AI model from the name.' },
          dei: { type: ['object', 'null'], description: 'Record in the industrial registry (MIEM).' },
          rupe: { type: ['object', 'null'], description: 'Record in RUPE, the State supplier registry.' },
        },
      },
      BuyerPattern: {
        type: 'object',
        properties: {
          buyerId: { type: 'string' },
          name: { type: 'string', example: 'Administración Nacional de Puertos' },
          totalContracts: { type: 'integer' },
          totalSpending: { type: 'number' },
          avgContractValue: { type: 'number' },
        },
      },
      BuyerDetail: {
        type: 'object',
        properties: {
          buyerId: { type: 'string' },
          name: { type: 'string' },
          totalContracts: { type: 'integer' },
          totalSpending: { type: 'number' },
          avgContractValue: { type: 'number' },
          years: { type: 'array', items: { type: 'integer' } },
          firstContractDate: { type: ['string', 'null'], format: 'date', description: 'Day of the first award with an amount. Null when it is not known.' },
          lastContractDate: { type: ['string', 'null'], format: 'date', description: 'Day of the latest award with an amount. Null when it is not known.' },
        },
      },
      Anomaly: {
        type: 'object',
        properties: {
          _id: { type: 'string' },
          releaseId: { type: 'string' },
          type: { type: 'string', example: 'price_spike' },
          severity: { type: 'string', example: 'high' },
          confidence: { type: 'number', example: 0.87 },
          description: { type: 'string' },
          detectedValue: { type: 'number', description: 'Unit price paid, in `currency`.' },
          expectedRange: { type: 'object', description: 'Usual unit price.', properties: { min: { type: 'number' }, max: { type: 'number' } } },
          currency: { type: 'string', example: 'UYU' },
          sourceYear: { type: 'integer', description: 'Year of the contract.' },
          metadata: { type: 'object', description: '`supplierName`, `buyerName`, `itemClassification` (`id`, `canonicalName`, `rubro`), `itemQuantity`, `zScore` and `baselineN` (past prices compared).' },
          aiVerdict: {
            type: 'object',
            description: 'AI review. Absent when it is pending.',
            properties: { explainable: { type: 'string', enum: ['yes', 'no', 'uncertain'] }, category: { type: 'string' }, reason: { type: 'string', description: 'In Spanish.' }, confidence: { type: 'number' } },
          },
          firstDetectedAt: { type: 'string', format: 'date-time', description: 'When the site first found it.' },
          createdAt: { type: 'string', format: 'date-time' },
        },
      },
      TopEntity: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          totalAmount: { type: 'number' },
          totalContracts: { type: 'integer' },
          transactionCount: { type: 'integer' },
          avgContractValue: { type: 'number' },
          rank: { type: 'integer' },
        },
      },
      CategoryDistribution: {
        type: 'object',
        properties: {
          category: { type: 'string' },
          description: { type: 'string' },
          totalAmount: { type: 'number' },
          contractCount: { type: 'integer' },
          percentage: { type: 'number', description: 'Share of ALL awarded spending in the same scope (the year, or all time). The rows returned do not add up to 100.' },
          rank: { type: 'integer' },
        },
      },
      SpendingTrendPoint: {
        type: 'object',
        properties: {
          date: { type: 'string', example: '2026-01-01' },
          value: { type: 'number' },
          count: { type: 'integer' },
        },
      },
      DashboardMetrics: {
        type: 'object',
        properties: {
          totalContracts: { type: 'integer' },
          totalSpending: { type: 'number' },
          totalSuppliers: { type: 'integer' },
          totalBuyers: { type: 'integer' },
          avgContractValue: { type: 'number' },
          currentYearGrowth: { type: 'number' },
          recentAnomalies: { type: 'integer' },
          calculatedAt: { type: 'string', format: 'date-time' },
        },
      },
      FilterOption: {
        type: 'object',
        description: 'One selectable filter value. Send `value` back to `/api/contracts` verbatim — it is '
          + 'the exact stored value, which is what keeps the filter index-backed.',
        properties: {
          value: { oneOf: [{ type: 'string' }, { type: 'number' }] },
          label: { type: 'string', description: 'Display text. Equal to `value` for most facets.' },
          ids: {
            type: 'array',
            items: { type: 'string' },
            description: 'Buyers only: the `buyer.id` values behind this option. Several ministries name their head '
              + 'office «Dirección General de Secretaría»; for those offices `value` is the id.',
          },
          count: { type: ['integer', 'null'], description: 'Matching releases. May lag the live collection — see `meta`. `null` when unknown.' },
        },
      },
      Pagination: {
        type: 'object',
        properties: {
          page: { type: 'integer', example: 1 },
          limit: { type: 'integer', example: 20 },
          total: { type: 'integer', example: 1543 },
          totalPages: { type: 'integer', example: 78 },
        },
      },
      CursorPagination: {
        type: 'object',
        description: 'Pagination used by `/api/contracts`. The total is bounded work by design, so read '
          + '`total` together with `totalIsCapped` and be ready for `total: null`.',
        properties: {
          page: { type: 'integer', example: 1 },
          limit: { type: 'integer', example: 25 },
          total: {
            type: ['integer', 'null'],
            description: 'Matching contracts. With no filters this is an estimate from collection '
              + 'metadata. With filters it is a real count **capped at 10001** — see `totalIsCapped`. '
              + '`null` means the count timed out or failed; fall back to `hasMore` and expect '
              + '`estimatedTotalPages` to be a guess.',
            example: 1543,
          },
          totalIsCapped: {
            type: 'boolean',
            description: 'When `true`, the real total exceeds 10,000 and `total` is only the cap — display '
              + 'it as "10,000+", not as an exact figure. Narrow the filters for an exact count.',
            example: false,
          },
          hasMore: { type: 'boolean', description: 'Whether another page exists. Reliable even when `total` is null.', example: true },
          estimatedTotalPages: { type: 'integer', description: 'Derived from `total`. When `total` is null or capped this is a lower bound, not the truth.', example: 62 },
          currentCount: { type: 'integer', description: 'Contracts in this page.', example: 25 },
        },
      },
      QueryMeta: {
        type: 'object',
        properties: {
          searchPerformed: { type: 'boolean', description: 'Whether `search` was present and survived sanitization.' },
          filtersApplied: { type: 'boolean', description: 'Whether any filter (including `search`) narrowed the collection. `false` means you are seeing the unfiltered collection.' },
          sortBy: { type: 'string', description: 'The sort actually applied, which may differ from what you asked for — `relevance` degrades to `date` without a `search`, as does any unknown value.' },
          sortOrder: { type: 'string', enum: ['asc', 'desc'] },
          executionTimeMs: { type: 'integer' },
        },
      },
      HasMorePagination: {
        type: 'object',
        description: 'Cursor-free pagination used by list endpoints that expose a total.',
        properties: {
          page: { type: 'integer', example: 1 },
          limit: { type: 'integer', example: 24 },
          total: { type: ['integer', 'null'], description: 'Null when the count took too long. Use `hasMore`.', example: 312 },
          hasMore: { type: 'boolean', example: true },
        },
      },
      OpenCall: {
        type: 'object',
        description: 'A live tender ("llamado"), keyed by `compraId`. Projected/merged from OCDS releases. '
          + 'A call with `source` comes from another official site: it has no `ocid` and no `classificationSet`.',
        properties: {
          compraId: { type: 'string', example: '1352393' },
          ocid: { type: 'string', example: 'ocds-yfs5dr-1352393', description: 'Absent when the call has a `source`.' },
          source: { type: 'string', enum: ['cnd', 'mevir', 'saltogrande'], description: 'Set when the call is not in the OCDS feed. `cnd`: published by the Corporación Nacional para el Desarrollo on llamados.cnd.org.uy. `mevir`: published by MEVIR on apps.mevir.org.uy. `saltogrande`: published by the Comisión Técnica Mixta de Salto Grande on saltogrande.org.' },
          title: { type: 'string', example: 'Licitación Abreviada 28/2026', description: 'Procedure type and file number, as the source publishes it.' },
          subject: { type: 'string', example: 'Adquisición de hasta 5000 kilos de carne equina', description: 'What is being bought, in one line (≤140 chars). Taken from `description`.' },
          description: { type: 'string', description: 'Full text. Only in the single-call response.' },
          buyer: { $ref: '#/components/schemas/Party' },
          procuringEntity: { $ref: '#/components/schemas/Party' },
          procurementMethod: { type: 'string' },
          procurementMethodDetails: { type: 'string', example: 'Licitación Abreviada' },
          status: { type: 'string', enum: ['open', 'clarification', 'amended', 'closed', 'awarded', 'cancelled'] },
          publishDate: { type: 'string', format: 'date-time' },
          tenderPeriod: { type: 'object', properties: { startDate: { type: 'string', format: 'date-time' }, endDate: { type: 'string', format: 'date-time', description: 'Reception deadline, in Uruguay local time (see **Dates** in the introduction).' } } },
          classificationSet: { type: 'array', items: { type: 'string' }, description: 'Deduped SICE/OCDS classification ids — the category match key.' },
          estimatedValue: { type: 'number' },
          currency: { type: 'string' },
          sourceUrl: { type: ['string', 'null'], format: 'uri', description: 'Official page of the call.' },
          firstSeenAt: { type: 'string', format: 'date-time', description: 'When this call was first ingested — the "is new?" signal.' },
          savedByMe: { type: 'boolean', description: 'Present when authenticated: whether you bookmarked it.' },
        },
      },
      OpenCallSummary: {
        type: 'object',
        properties: {
          available: { type: 'boolean' },
          hasPliego: { type: 'boolean', description: 'Present when `available` is false: whether a tender document in PDF or Word exists to summarise.' },
          summary: {
            type: 'object',
            description: 'Advisory AI summary. Present when `available` is true.',
            properties: {
              objeto: { type: 'string' },
              requisitosClave: { type: 'array', items: { type: 'string' } },
              plazos: { type: 'object' },
              garantias: { type: 'string' },
              criteriosEvaluacion: { type: 'array', items: { type: 'string' } },
              disclaimer: { type: 'string' },
            },
          },
        },
      },
      PriceBenchmark: {
        type: 'object',
        properties: {
          classificationId: { type: 'string' },
          label: { type: 'string' },
          priceBaselines: {
            type: 'array',
            items: { type: 'object', properties: { currency: { type: 'string' }, unitName: { type: 'string' }, n: { type: 'integer' }, p25: { type: 'number' }, p50: { type: 'number' }, p75: { type: 'number' }, p95: { type: 'number' } } },
          },
        },
      },
      Category: {
        type: 'object',
        description: 'A SICE catalog node — a rubro (familia/subfamilia/clase/subclase) or an article. `token` is what alerts store.',
        properties: {
          token: { type: 'string' },
          label: { type: 'string' },
          level: { type: 'string', enum: ['familia', 'subfamilia', 'clase', 'subclase', 'articulo'] },
          path: { type: 'string' },
          articleCount: { type: 'integer' },
        },
      },
      ProductAnalytics: {
        type: 'object',
        properties: {
          code: { type: 'string', description: 'Catalogue code == OCDS classification id.' },
          canonicalName: { type: 'string' },
          description: { type: 'string' },
          totalUYU: { type: 'number' },
          lineCount: { type: 'integer' },
          contractCount: { type: 'integer' },
          buyerCount: { type: 'integer' },
          supplierCount: { type: 'integer' },
          lastYear: { type: 'integer' },
          currencies: { type: 'array', items: { type: 'string' } },
          unitName: { type: 'string' },
          rubroPath: { type: 'string', example: '2.4.7.1' },
          topBuyers: { type: 'array', description: 'Only for one code.', items: { type: 'object', properties: { id: { type: 'string' }, name: { type: 'string' }, spendUYU: { type: 'number' }, lines: { type: 'integer' } } } },
          topSuppliers: { type: 'array', description: 'Only for one code.', items: { type: 'object', properties: { id: { type: 'string' }, name: { type: 'string' }, spendUYU: { type: 'number' }, lines: { type: 'integer' } } } },
          byYear: { type: 'array', description: 'Only for one code.', items: { type: 'object', properties: { year: { type: 'integer' }, spendUYU: { type: 'number' }, lines: { type: 'integer' } } } },
          priceUnits: { type: 'array', description: 'Only for one code. Unit price range by currency and unit. Never compare two rows.', items: { type: 'object', properties: { currency: { type: 'string' }, unitName: { type: 'string' }, n: { type: 'integer' }, min: { type: 'number' }, p25: { type: 'number' }, p50: { type: 'number' }, p75: { type: 'number' }, p95: { type: 'number' }, max: { type: 'number' } } } },
          variants: { type: ['object', 'null'], description: 'Only for one code. Whether the code mixes different products.' },
          related: { type: 'array', description: 'Only for one code. Similar codes.', items: { type: 'object', properties: { code: { type: 'string' }, name: { type: 'string' }, contractCount: { type: 'integer' } } } },
        },
      },
      ProviderAnomaly: {
        type: 'object',
        properties: {
          supplierName: { type: 'string' },
          flagCount: { type: 'integer' },
          worstZ: { type: 'number' },
          captive: { type: 'boolean', description: 'All flags concentrated with a single buyer.' },
          topBuyer: { type: 'string' },
          overprice: { type: 'array', items: { type: 'object', properties: { currency: { type: 'string' }, amount: { type: 'number' } } } },
        },
      },
      ProviderLoadError: {
        type: 'object',
        properties: {
          supplierName: { type: 'string' },
          flagCount: { type: 'integer', description: 'Number of data-load-error flags for this provider.' },
          topCategory: { type: 'string', enum: ['error-carga', 'moneda-erronea'], description: 'The provider\'s most frequent load-error type.' },
          categories: { type: 'array', items: { type: 'object', properties: { category: { type: 'string' }, count: { type: 'integer' } } } },
          worstZ: { type: 'number' },
          captive: { type: 'boolean', description: 'All errors concentrated at a single agency.' },
          topBuyer: { type: 'string' },
          overprice: { type: 'array', description: 'Estimated mis-loaded amount per currency (a data-quality distortion, not money billed).', items: { type: 'object', properties: { currency: { type: 'string' }, amount: { type: 'number' } } } },
        },
      },
      OrganismGroup: {
        type: 'object',
        properties: {
          groupKey: { type: 'string', example: 'intendencias' },
          label: { type: 'string', example: 'Intendencias' },
          members: { type: 'array', items: { $ref: '#/components/schemas/OrganismTotal' } },
          total: { type: 'number' },
          contracts: { type: 'integer' },
          byYear: { type: 'array', items: { $ref: '#/components/schemas/OrganismYear' } },
        },
      },
      OrganismTotal: {
        type: 'object',
        properties: {
          buyerId: { type: 'string', example: '98-1' },
          total: { type: 'number' },
          contracts: { type: 'integer' },
          minYear: { type: 'integer' },
          maxYear: { type: 'integer' },
          byYear: { type: 'array', items: { $ref: '#/components/schemas/OrganismYear' } },
        },
      },
      OrganismYear: {
        type: 'object',
        properties: { year: { type: 'integer' }, total: { type: 'number' }, contracts: { type: 'integer' } },
      },
      Watch: {
        type: 'object',
        description: 'A saved alert. `categories`/`keywords` are OR-triggers; `buyers`, value range and `procurementMethods` are AND-refinements.',
        properties: {
          _id: { type: 'string' },
          name: { type: 'string' },
          active: { type: 'boolean' },
          categories: { type: 'array', items: { type: 'string' }, description: 'SICE/OCDS classification ids (tokens).' },
          keywords: { type: 'array', items: { type: 'string' } },
          keywordMode: { type: 'string', enum: ['any', 'all'] },
          buyers: { type: 'array', items: { type: 'string' } },
          minValue: { type: 'number' },
          maxValue: { type: 'number' },
          procurementMethods: { type: 'array', items: { type: 'string' } },
          createdAt: { type: 'string', format: 'date-time' },
        },
      },
      WatchInput: {
        type: 'object',
        required: ['name'],
        description: 'At least one of `categories`, `keywords` or `buyers` must be provided.',
        properties: {
          name: { type: 'string' },
          active: { type: 'boolean', default: true },
          categories: { type: 'array', items: { type: 'string' } },
          keywords: { type: 'array', items: { type: 'string' } },
          keywordMode: { type: 'string', enum: ['any', 'all'], default: 'any' },
          buyers: { type: 'array', items: { type: 'string' } },
          minValue: { type: 'number' },
          maxValue: { type: 'number' },
          procurementMethods: { type: 'array', items: { type: 'string' } },
        },
      },
      SavedCall: {
        type: 'object',
        properties: {
          _id: { type: 'string' },
          compraId: { type: 'string' },
          note: { type: 'string' },
          reminderDaysBefore: { type: 'integer' },
          createdAt: { type: 'string', format: 'date-time' },
        },
      },
      CalendarItem: {
        type: 'object',
        properties: {
          compraId: { type: 'string' },
          title: { type: 'string' },
          buyer: { type: 'string' },
          status: { type: 'string' },
          endDate: { type: ['string', 'null'], format: 'date-time', description: 'Reception deadline, in Uruguay local time (see **Dates** in the introduction).' },
          sourceUrl: { type: ['string', 'null'], format: 'uri' },
          saved: { type: 'boolean' },
          matched: { type: 'boolean', description: 'Matched by one of your active watches.' },
        },
      },
      Preferences: {
        type: 'object',
        properties: {
          email: { type: 'string' },
          emailVerified: { type: 'boolean' },
          locale: { type: 'string', enum: ['es', 'en'] },
          notificationPrefs: { type: 'object', properties: { enabled: { type: 'boolean' }, frequency: { type: 'string', enum: ['instant', 'daily'] } } },
        },
      },
      ApiKey: {
        type: 'object',
        description: 'An API key (metadata only — the secret is never returned after creation).',
        properties: {
          _id: { type: 'string' },
          label: { type: 'string' },
          prefix: { type: 'string', example: 'gk_live_ab12cd34' },
          scopes: { type: 'array', items: { type: 'string', enum: ['read', 'write'] } },
          lastUsedAt: { type: ['string', 'null'], format: 'date-time' },
          createdAt: { type: 'string', format: 'date-time' },
        },
      },
      ApiKeyCreated: {
        type: 'object',
        description: 'The create response — the only place the full secret `token` appears.',
        properties: {
          id: { type: 'string' },
          label: { type: 'string' },
          prefix: { type: 'string' },
          scopes: { type: 'array', items: { type: 'string' } },
          token: { type: 'string', description: 'The full secret. Shown once — store it now.', example: 'gk_live_ab12cd34_Xy...' },
        },
      },
      WebhookInput: {
        type: 'object',
        required: ['url', 'events'],
        properties: {
          url: { type: 'string', format: 'uri', description: 'Public HTTPS endpoint to receive events.', example: 'https://hooks.zapier.com/hooks/catch/1/abc' },
          events: { type: 'array', items: { type: 'string', enum: ['tender.matched', 'anomaly.detected', 'award.created'] }, example: ['tender.matched'] },
          filters: {
            type: 'object',
            description: 'Optional narrowing; without filters you receive every event. `tender.matched` accepts categories, keywords, buyers and minAmount; `anomaly.detected` accepts minZ, severity and minAmount; `award.created` accepts supplierId, buyers and minAmount. A filter that does not apply to every chosen event is rejected with 400.',
            properties: {
              categories: { type: 'array', items: { type: 'string' } },
              keywords: { type: 'array', items: { type: 'string' } },
              buyers: { type: 'array', items: { type: 'string' } },
              minAmount: { type: 'number', description: 'For awards, the total in UYU. For anomalies, the unit price in the currency of the event. Tenders rarely publish an amount, and one without an amount always passes.' },
              minZ: { type: 'number' },
              severity: { type: 'string', enum: ['low', 'medium', 'high', 'critical'] },
              supplierId: { type: 'string', description: 'Supplier id or bare 12-digit RUT. Any spelling matches every spelling of the same supplier.' },
            },
          },
        },
      },
      WebhookSubscription: {
        type: 'object',
        properties: {
          _id: { type: 'string' },
          url: { type: 'string', format: 'uri' },
          events: { type: 'array', items: { type: 'string' } },
          filters: { type: ['object', 'null'] },
          active: { type: 'boolean' },
          failureCount: { type: 'integer', description: 'Consecutive failed attempts. The subscription is disabled after 15 or more spread over at least 24 hours.' },
          lastDeliveryAt: { type: ['string', 'null'], format: 'date-time' },
          createdAt: { type: 'string', format: 'date-time' },
        },
      },
      WebhookCreated: {
        type: 'object',
        description: 'Create response — the only place the signing `secret` appears.',
        properties: {
          id: { type: 'string' },
          url: { type: 'string' },
          events: { type: 'array', items: { type: 'string' } },
          filters: { type: ['object', 'null'] },
          active: { type: 'boolean' },
          secret: { type: 'string', description: 'HMAC signing secret. Shown once — store it to verify signatures.', example: 'whsec_...' },
        },
      },
      ChangesPage: {
        type: 'object',
        description: 'A page from a `/api/v1/*/changes` feed, newest row first.',
        properties: {
          success: { type: 'boolean', example: true },
          data: { type: 'array', items: { type: 'object' }, description: 'The rows — shape depends on the feed (OpenCall, Anomaly, or award release).' },
          nextCursor: { type: 'string', description: 'The newest row you have seen. Pass it back as `since` on the next poll. Always present, even with no rows.' },
          hasMore: { type: 'boolean', description: 'Newer rows than `nextCursor` are likely waiting. Always `false` without `since`.' },
        },
      },
    },
  },
} as const
