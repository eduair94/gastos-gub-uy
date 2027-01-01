/**
 * Las lecturas públicas que `openapi.ts` no describe: investigaciones, contactos, Parlamento,
 * boletines y los análisis precalculados. `openapi.ts` las suma a su `paths`.
 *
 * Cada parámetro sale del handler y cada campo salió de una respuesta real (26-12-2026).
 * `tests/unit/openapi-coverage.test.ts` falla si aparece un `*.get.ts` sin documentar.
 *
 * Los `parameters` van escritos en el lugar, nunca con `$ref`: `undocumented-params.ts` lee `name` e `in`.
 */

import { PRESS_TYPES } from '../../../shared/press/query'

type Schema = Record<string, unknown>
type Properties = Record<string, Schema>

// ---- Esquemas cortos ----
const text = (description?: string, extra: Schema = {}): Schema => ({ type: 'string', ...(description ? { description } : {}), ...extra })
const maybeText = (description?: string): Schema => ({ type: ['string', 'null'], ...(description ? { description } : {}) })
const integer = (description?: string): Schema => ({ type: 'integer', ...(description ? { description } : {}) })
const number = (description?: string): Schema => ({ type: 'number', ...(description ? { description } : {}) })
const maybeNumber = (description?: string): Schema => ({ type: ['number', 'null'], ...(description ? { description } : {}) })
const flag = (description?: string): Schema => ({ type: 'boolean', ...(description ? { description } : {}) })
const instant = (description?: string): Schema => ({ type: 'string', format: 'date-time', ...(description ? { description } : {}) })
const maybeInstant = (description?: string): Schema => ({ type: ['string', 'null'], format: 'date-time', ...(description ? { description } : {}) })
const choice = (values: readonly string[], description?: string): Schema => ({ type: 'string', enum: values, ...(description ? { description } : {}) })
const object = (properties: Properties, description?: string): Schema => ({ type: 'object', properties, ...(description ? { description } : {}) })
const list = (items: Schema, description?: string): Schema => ({ type: 'array', items, ...(description ? { description } : {}) })
const rows = (properties: Properties, description?: string): Schema => list(object(properties), description)
const nullable = (schema: Schema): Schema => ({ ...schema, type: [schema.type, 'null'] })

// ---- Respuestas ----
const ok = (description: string, data: Schema, topLevel: Properties = {}) => ({
  description,
  content: { 'application/json': { schema: object({ success: { type: 'boolean', example: true }, data, ...topLevel }) } },
})
const failure = (description: string) => ({
  description, content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
})
const BAD_NUMBER = failure('A numeric filter is not a number.')
const LIMITED = { $ref: '#/components/responses/RateLimited' }
const NOT_BUILT = 'The precomputed collection is empty. Retry later.'

// ---- Parámetros ----
const query = (name: string, description: string, schema: Schema, example?: unknown) => ({
  name, in: 'query', description, schema, ...(example === undefined ? {} : { example }),
})
const requiredQuery = (name: string, description: string, schema: Schema, example?: unknown) => ({
  ...query(name, description, schema, example), required: true,
})
const path = (name: string, description: string, example: string, schema: Schema = { type: 'string' }) => ({
  name, in: 'path', required: true, description, schema, example,
})
const pageParam = (maximum?: number) => query('page', 'Page number (1-based).', { type: 'integer', minimum: 1, ...(maximum ? { maximum } : {}), default: 1 })
const limitParam = (byDefault: number, maximum: number) => query('limit', 'Items per page. A larger value is reduced to the maximum.', { type: 'integer', minimum: 1, maximum, default: byDefault })
const sortOrderParam = query('sortOrder', 'Sort direction.', { type: 'string', enum: ['asc', 'desc'], default: 'desc' })

// ---- Paginación ----
/** Dos nombres para el mismo dato: unas rutas devuelven `pages` y otras `totalPages`. */
const pages = object({ page: integer(), limit: integer(), total: integer('Rows that match the filters.'), pages: integer() })
const totalPages = object({ page: integer(), limit: integer(), total: integer('Rows that match the filters.'), totalPages: integer() })

const bilingual = (properties: Properties) => ({
  es: object(properties, 'Spanish text.'),
  en: object(properties, 'English text.'),
})
const source = { outlet: text(), title: text(), url: text(), date: text('`YYYY-MM-DD` or `YYYY-MM`.') }

const SUPPLIER_CATEGORIES = ['medio-tv', 'medio-radio', 'medio-prensa', 'medio-digital', 'medio-via-publica', 'agencia-publicidad', 'productora', 'organismo-publico', 'empresa', 'cooperativa', 'persona'] as const

// ---- Prensa ----
const forAiParam = query('para', '`ia`: send it when an AI model reads the answer. It leaves out the outlets that ask AI not to use their content.', { type: 'string', enum: ['ia'] })
export const pressFilters = [
  query('q', 'Words of the headline. Every word must appear, in any order. Case and accents do not matter. A word of 5 letters or more also matches its longer forms. Capped at 120 characters.', { type: 'string', maxLength: 120 }, 'ley competitividad'),
  query('medio', 'Outlet id, or several joined by commas. `/api/prensa/medios` lists them.', { type: 'string' }, 'el-pais,la-diaria'),
  query('tipo', '`prensa`: newspapers, radio and TV. `oficial`: the Presidency.', { type: 'string', enum: PRESS_TYPES }),
  query('politica', '`1`: only headlines about Uruguayan politics.', { type: 'string', enum: ['1'] }),
  query('desde', 'First day, `YYYY-MM-DD`, Montevideo time.', { type: 'string', format: 'date' }),
  query('hasta', 'Last day, included.', { type: 'string', format: 'date' }),
  forAiParam,
]

// ---- Contactos ----
const contactFilters = [
  query('origen', 'Which records to return. `todas`: every record with some contact channel, plus the registered suppliers with no award. `con-email`: only records with a deliverable email. `sin-adjudicaciones`: only registered suppliers that never won an award.', { type: 'string', enum: ['todas', 'con-email', 'sin-adjudicaciones'], default: 'todas' }),
  query('verified', '`1`: only records with a verified email. `0`: with `origen=con-email`, also accept unverified emails.', { type: 'string', enum: ['1', '0'] }),
  query('search', 'Supplier **name** only. Every word must appear, in any order. Case and accents do not matter. Capped at 120 characters.', { type: 'string', maxLength: 120 }, 'construccion'),
  query('categoria', 'Kind of supplier. An AI model assigned it from the name, so it can be wrong.', { type: 'string', enum: SUPPLIER_CATEGORIES }),
  query('hasPhone', '`1`: only records with a phone.', { type: 'string', enum: ['1'] }),
  query('hasWebsite', '`1`: only records with a website.', { type: 'string', enum: ['1'] }),
  query('rubro', 'Catalogue code. Take it from `classificationId` in `/api/contacts/rubros`.', { type: 'string' }, '4771'),
  query('tamano', 'Company size in the industrial registry of the Ministry of Industry (MIEM). Only registered companies have it.', { type: 'string', enum: ['micro', 'pequena', 'mediana', 'gran'] }),
  query('departamento', 'Department in the industrial registry (MIEM). Exact name, case-insensitive.', { type: 'string' }, 'MONTEVIDEO'),
  query('dei', '`1`: only companies in the industrial registry (MIEM).', { type: 'string', enum: ['1', 'true'] }),
  query('rupeEstado', 'Status in RUPE, the State supplier registry.', { type: 'string', enum: ['ACTIVO', 'BAJA DGI', 'BAJA VOLUNTARIA', 'EN INGRESO'] }),
  query('onlyDirect', '`1`: only suppliers whose known awards are all direct purchases.', { type: 'string', enum: ['1', 'true'] }),
]
const contactSortParams = [
  query('sortBy', '`priority` puts the suppliers with more awarded money first.', { type: 'string', enum: ['priority', 'name'], default: 'priority' }),
  sortOrderParam,
]
const buyerContactFilters = [
  query('q', 'Words to look for, with the full-text index. One matching word is enough.', { type: 'string' }, 'hospital'),
  query('search', 'Alias of `q`. Used only when `q` is absent.', { type: 'string' }),
  query('grupo', 'Organism group.', { type: 'string', enum: ['intendencias', 'ministerios', 'salud', 'entes', 'educacion'] }),
  query('hasEmail', '`1`: only contacts with an email.', { type: 'string', enum: ['1'] }),
  query('hasPhone', '`1`: only contacts with a phone.', { type: 'string', enum: ['1'] }),
  query('minLlamados', 'Only organisms with at least this many published calls.', { type: 'integer', minimum: 1 }),
  query('sortBy', '`llamados`: more published calls first. `organism`: by name.', { type: 'string', enum: ['llamados', 'organism'], default: 'llamados' }),
]
const formatParam = query('format', 'File format.', { type: 'string', enum: ['csv', 'xlsx', 'json', 'vcf'], default: 'csv' })

const binary = { schema: { type: 'string', format: 'binary' } }
const exportResponses = {
  200: {
    description: 'The file, as an attachment.',
    headers: {
      'X-Export-Limit': { description: 'Maximum rows in one file.', schema: { type: 'integer', example: 50000 } },
      'X-Export-Total': { description: 'Rows that match the filters.', schema: { type: 'integer' } },
      'X-Export-Truncated': { description: 'Whether the file leaves rows out.', schema: { type: 'string' } },
    },
    content: {
      'text/csv': binary,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': binary,
      'application/json': binary,
      'text/vcard': binary,
    },
  },
  400: failure('`format` is not one of the four formats, or a numeric filter is not a number.'),
  429: failure('More than 5 export requests in one minute.'),
  503: failure('Another export is running on this server. Wait for the seconds in `Retry-After`.'),
}
const EXPORT_NOTE = 'This endpoint returns a **file**, not a JSON envelope. The limit is **5 requests per minute**, also with an API key. '
  + 'One file holds at most 50,000 rows. The server runs one export at a time.'

const contactChannel = { source: text('How the site found it: `website`, `googleMaps`, `rupe`, …'), sourceUrl: maybeText('Page that shows it.'), confidence: number('0 to 1.') }
const catalogShare = rows({ classificationId: text(), label: text(), share: number('Part of the awards of the supplier, 0 to 1.') }, 'Main catalogue items it sold.')
const rupeRecord = nullable(object({
  rut: text(), pais: maybeText(), denominacionSocial: maybeText(), domicilioFiscal: maybeText(), localidad: maybeText(),
  departamento: maybeText(), estado: maybeText(), lat: maybeNumber(), lng: maybeNumber(),
}, 'Record in RUPE, the State supplier registry. Null when there is no match.'))

const supplierContact = object({
  supplierId: text(), rut: maybeText(), name: text(),
  email: maybeText('Best email.'),
  emails: rows({ email: text(), ...contactChannel, mxValid: flag('The domain accepts mail.'), status: text(), isRoleAccount: flag('A shared mailbox such as `info@`.') }),
  website: maybeText(), websiteSource: maybeText(), websiteSourceUrl: maybeText(),
  phone: maybeText('Best phone.'), phoneSource: maybeText(),
  phones: rows({ phone: text(), ...contactChannel }),
  websitePhone: maybeText(), websiteAddress: maybeText(), contactFormUrl: maybeText(),
  socialLinks: rows({ platform: text(), url: text(), label: text(), source: text(), sourceUrl: maybeText() }),
  locality: maybeText(), address: maybeText(), placeSource: maybeText('Registry or service that gave the address.'), mapsUrl: maybeText(), hours: maybeText(),
  lat: maybeNumber(), lng: maybeNumber(),
  rubro: maybeText('Main catalogue item.'), rubros: catalogShare,
  methods: list(text(), 'Sources that the site consulted, also those with no result.'),
  priorityScore: number(), neverAwarded: flag('Registered, with no award in this data.'), rupeEstado: maybeText(),
  onlyDirectAward: flag(), directAwardCount: integer(),
  dei: nullable(object({ estado: maybeText() }, 'Industrial registry record.')),
})

// ---- Cruces con el gasto (casos, curros, recopilatorios) ----
const kpis = object({ total: number('UYU.'), count: integer('Purchases.'), suppliers: integer() })
const spendByYear = rows({ year: integer(), count: integer(), value: number('UYU.') })
const spendSuppliers = rows({ name: text(), value: number('UYU.'), count: integer() }, 'Top suppliers, at most 10.')
const spendCategories = rows({ name: text(), value: number('UYU.'), contracts: integer() }, 'Top catalogue items, at most 8.')
const ledger = (maximum: number) => rows({
  id: text('Release id. Use it with `/api/contracts/{id}`.'), title: text(), buyerName: text(), supplier: maybeText(),
  amount: maybeNumber('UYU.'), date: instant(), sourceUrl: text('Official page.'),
}, `Largest purchases, at most ${maximum}.`)
const spendMeta = object({
  crossReferenceBasis: text('What the total covers.'), supplierValueBasis: text(), categoryValueBasis: text(),
  totalExcludesAbove: number('A purchase of this amount or more is left out as an error of the source.'),
}, 'How the figures are made.')

const CASO_THEMES = ['salud-mental', 'cancer', 'defensa', 'telecomunicaciones', 'obra-publica', 'educacion', 'energia', 'seguridad', 'agua', 'vivienda', 'transporte', 'estado-y-fondos', 'ambiente', 'deporte-y-cultura', 'gasto-observado', 'tribunal-de-cuentas'] as const
const CASO_KINDS = ['judicial', 'auditoria', 'gestion', 'debate'] as const
const CASO_STATUSES = ['condena', 'procesamiento', 'formalizacion', 'imputacion', 'juicio', 'investigacion', 'denuncia', 'absolucion', 'archivo', 'rescision', 'auditoria', 'pronunciamiento', 'sobrecosto', 'inconcluso', 'en-ejecucion', 'terminado', 'debate', 'sin-resolver'] as const
const CURRO_STATUSES = ['denuncia', 'auditoria', 'investigacion', 'imputacion', 'formalizacion', 'procesamiento', 'juicio', 'condena', 'absolucion', 'archivo', 'rescision'] as const
const amountReported = maybeText('Figure as the cited sources published it. It is a text, not a computed amount.')
const investigationPath = maybeText('Page of the site with the full investigation.')

// ---- Nota diaria ----
const DAILY_LANES = ['pico-organismo', 'proveedor-nuevo', 'concentracion-rubro', 'anomalia-sin-explicar', 'oferente-unico', 'salto-precio', 'reiteracion-nueva', 'directa-repetida'] as const
const WITHDRAWN_REASONS = ['not-first', 'shared-amount', 'mixed-price', 'wide-window', 'wrong-total'] as const
const dailyNote: Properties = {
  slug: text(), dayKey: text('`YYYY-MM-DD`.'), lane: choice(DAILY_LANES, 'Kind of finding.'), subjectLabel: text('Organism, supplier or article.'),
  amountUyu: maybeNumber('UYU.'), contractCount: integer(), publishedAt: instant(),
  ...bilingual({
    title: text(), dek: text(), measured: text('What the data shows.'), contexto: text(), norm: text('Rule that applies.'), normCite: text(),
    missing: text('What the data does not show.'), answers: text('Who can answer.'),
  }),
  sources: rows({ ...source, checkedAt: instant(), httpStatus: integer() }),
  ocids: list(text(), 'Purchases behind the note.'),
}

// ---- Temas ----
const TOPIC_CATEGORIES = ['vbg-atencion', 'comuna-mujer', 'capacitacion', 'campana-publicidad', 'obra-infraestructura', 'lgbt-diversidad', 'afrodescendencia', 'consultoria-estudio', 'insumo-generico', 'falso-positivo'] as const
const PARTIES = ['FA', 'PN', 'PC', 'CR'] as const
const topicKey = path('key', 'Topic key. Today there is one topic: `genero-diversidad`. Its slug `genero` also works.', 'genero-diversidad', { type: 'string', enum: ['genero-diversidad', 'genero'] })
const topicContract: Properties = {
  ocid: text(), releaseId: text(), compraId: text(), title: text(), description: maybeText(), buyerId: text(), buyerName: text(), sourceYear: integer(), date: instant(),
  amount: number('UYU. It is 0 when the purchase has no amount: read `hasAmount`.'), hasAmount: flag(), category: choice(TOPIC_CATEGORIES),
  procurementMethod: maybeText(), party: { type: ['string', 'null'], description: 'Party that governed the organism on that date.' }, partyLabel: maybeText(), firstSeenAt: instant(),
}

// ---- Evolución del gasto ----
const mover = rows({
  key: text(), label: text(), delta: number('Real change against the previous year, UYU of today.'), share: number(), current: number(), previous: number(),
})
const trendYear: Properties = {
  year: integer(), partial: flag('The year is not complete. Do not compare it.'), missingBuyers: list({}, 'Large buyers with no data in the year.'),
  nominalUyu: number('Pesos of each month.'), realUyu: number('Pesos of today, deflated with the Indexed Unit (UI).'), usd: number('US dollars at the average rate of each month.'),
  rawNominalUyu: number('Before the exclusions.'), releases: integer(), buyers: integer(), suppliers: integer(), uiAvg: number(), usdAvg: number(),
  gdpNominalUyu: maybeNumber(), pctOfGdp: maybeNumber('Ratio, not a percentage: 0.06 is 6%.'), centralGovExpenseUyu: maybeNumber(), pctOfCentralGovExpense: maybeNumber(),
  population: maybeNumber(), realPerCapita: maybeNumber(), usdPerCapita: maybeNumber(),
  exclusions: list({ type: 'object' }, 'Records left out because their amount is impossible.'), excludedCount: integer(), excludedNominalUyu: number(), unconvertibleCount: integer('Records in a currency with no rate.'),
  bridge: nullable(object({
    base: number(), inflation: number(), entrants: number(), exits: number(), panelDelta: number(), total: number(), realDelta: number(),
    panelBuyers: integer(), entrantBuyers: integer(), exitBuyers: integer(),
  }, 'Why the nominal total moved: inflation, organisms that enter or leave the data, and real change. Null in a partial year.')),
  priceQuantity: nullable(object({
    quantity: number(), price: number(), matchedDelta: number(), matchedTotal: number(), coverage: number('Part of the spending that this split covers, 0 to 1.'), codes: integer(), droppedCodes: integer(),
  }, 'Split of the change into price and quantity. Null in a partial year.')),
  topBuyers: { ...mover, description: 'Organisms that moved the total. Empty in a partial year.' },
  topCategories: { ...mover, description: 'Catalogue items that moved the total. Empty in a partial year.' },
  events: rows({ releaseId: text(), ocid: text(), title: text(), buyerName: text(), supplierName: maybeText(), nominalUyu: number(), share: maybeNumber(), awardedYear: integer('Present when the award is from another year.') }, 'Largest single purchases.'),
  narrativeEs: text(), narrativeEn: text(), narrativeSource: text('`template` when a fixed template wrote it.'),
}
const trendMethod = object({
  artifactCeilingReal: number('A purchase above this real amount is left out.'), totalExcluded: integer('Purchases left out of the whole series. Not present for one year.'), deflator: text(), fx: text(), macroSource: object({ name: text(), url: text() }, 'Source of GDP and population.'),
}, 'How the figures are made.')

// ---- Parlamento ----
const videoId = path('videoId', 'YouTube id of the session video. `/api/parlamento` lists them.', '7IJh59mBJTA', { type: 'string', pattern: '^[A-Za-z0-9_-]{6,20}$' })
const CHAMBERS = ['senadores', 'representantes', 'asamblea'] as const
const TOPIC_OUTCOME = choice(['aprobado', 'rechazado', 'mixto', 'sin-votacion'])
const neighbour = nullable(object({ videoId: text(), headline: text(), sessionDate: instant() }))
const vote = { t: integer('Second of the video.'), inFavor: integer(), present: integer(), result: text('`afirmativa` or `negativa`.'), majority: maybeText(), subject: maybeText(), scope: maybeText() }

const topSpend = rows({ id: text(), name: text(), total: number('UYU.') })

const twoLanguages = object({ es: text(), en: text() })
const trackingSource = object({ name: text(), url: text() })
const trackingEvent = {
  key: text(), date: instant(), kind: choice(['prensa', 'presidencia', 'votacion', 'norma', 'pedido-informes', 'nota-editorial'], 'Where the event comes from.'), text: text('Literal headline or official text, or a sentence of the site when `kind` is `nota-editorial`.'),
  textEn: maybeText('Only the sentences of the site are translated.'), sources: list(trackingSource), outletId: maybeText(), sourceType: maybeText(),
}
const trackingHead = {
  slug: text(), origin: choice(['curado', 'automatico']), status: choice(['publicado', 'cerrado'], '`cerrado`: no events in 60 days.'),
  title: twoLanguages, question: twoLanguages, summary: { ...twoLanguages, description: 'The short answer.' }, openedAt: instant(), lastEventAt: instant(),
}

export const readPaths = {
  // ---- Agenda, cambio y lugares ----
  '/api/agenda': {
    get: {
      tags: ['Dashboard'],
      operationId: 'getAgenda',
      summary: 'What entered the registry lately',
      description: 'One call for a daily overview: purchases that entered the official feed per day, the latest purchases, exchange rates, press about State organisms and the last weekly issues.\n\n'
        + 'Today is partial until the day ends. `date` is the day the record entered the feed, not the day of the purchase. Sums leave out impossible amounts (5e10 UYU or more) and income. '
        + 'Press is sorted by the date of the outlet: it is not a list of what changed since yesterday.',
      responses: {
        200: ok('Daily overview.', object({
          registry: object({
            today: object({ day: text('`YYYY-MM-DD`.'), count: integer(), uyu: number() }),
            series: rows({ day: text(), count: integer(), uyu: number() }, 'Last 14 days, newest first.'),
            workday: object({ average: number(), min: integer(), max: integer(), restMax: integer('Busiest rest day.') }, 'Records per working day in the series.'),
            latest: rows({ id: text(), ocid: text(), date: instant(), buyer: text(), buyerId: text(), supplier: maybeText(), supplierId: maybeText(), title: maybeText(), uyu: maybeNumber() }, 'Last 8 purchases.'),
          }),
          fx: rows({ month: text('`YYYY-MM`.'), usd: number('UYU per US dollar.'), ui: number('UYU per Indexed Unit.'), updatedAt: instant() }, 'Last two months.'),
          press: rows({ buyerId: text(), buyerName: text(), title: text(), link: text(), source: text(), publishedAt: instant(), sourceType: choice(['prensa', 'oficial', 'partidaria']) }, 'Last 10 articles.'),
          pressCount: object({ total: integer(), week: integer() }),
          issues: rows({ slug: text('Use it with `/api/blog/{slug}`.'), weekKey: text(), title: text(), periodStart: instant(), periodEnd: instant(), publishedAt: instant(), eligibleExpenseCount: integer() }, 'Last 3 weekly issues.'),
        })),
      },
    },
  },
  '/api/rates': {
    get: {
      tags: ['Catalog'],
      operationId: 'getExchangeRates',
      summary: 'Monthly exchange rates and UI',
      description: 'Monthly averages of the Central Bank of Uruguay (BCU): pesos per US dollar, per euro and per Indexed Unit (UI). The site converts amounts with these values. A month can lack one of the three.',
      responses: {
        200: ok('Rates by month.', object({
          byMonth: { type: 'object', description: 'Key `YYYY-MM`.', additionalProperties: object({ usd: number(), eur: number(), ui: number() }), example: { '2026-12': { usd: 41.377944, eur: 44.559995, ui: 6.734381 } } },
          latestUi: number('Last known UI. Divide by the UI of a month to bring an amount to pesos of today.'),
        })),
      },
    },
  },
  '/api/geo/search': {
    get: {
      tags: ['Search'],
      operationId: 'searchPlace',
      summary: 'Find a place in Uruguay',
      description: 'Turns a place name into coordinates, for example to center `/api/contacts/map`. It asks OpenStreetMap Nominatim, so send complete queries: do not call it on every key press. The answer is cached for 24 hours. '
        + '`Accept-Language` sets the language of the labels.',
      parameters: [requiredQuery('q', 'Place name or address.', { type: 'string', minLength: 3, maxLength: 120 }, 'Salto')],
      responses: {
        200: ok('At most 10 places.', object({
          results: rows({
            id: text(), label: text(), lat: number(), lng: number(), type: text('OpenStreetMap type.'),
            bounds: nullable(object({ south: number(), north: number(), west: number(), east: number() })),
          }),
        })),
        400: failure('`q` has fewer than 3 characters.'),
        429: LIMITED,
        502: failure('OpenStreetMap did not answer.'),
      },
    },
  },

  // ---- Análisis ----
  '/api/analytics/anomalies/facets': {
    get: {
      tags: ['Analytics'],
      operationId: 'listAnomalyFacetValues',
      summary: 'Values you can filter anomalies by',
      description: 'Values of one field across the detected anomalies, most frequent first. Send the returned `value` to `/api/analytics/anomalies`: `supplierName` goes to `supplier`, `buyerName` to `buyer`, and the other two keep their name.',
      parameters: [
        requiredQuery('field', 'Field to list.', { type: 'string', enum: ['supplierName', 'buyerName', 'rubroName', 'product'] }, 'buyerName'),
        query('search', 'Text that the value must contain. It applies from 2 characters. `supplierName` also accepts a RUT, and `product` also accepts a catalogue code.', { type: 'string', maxLength: 120 }, 'hospital'),
        limitParam(15, 30),
      ],
      responses: {
        200: ok('Values with their number of anomalies.', rows({ value: text(), label: text(), count: integer() })),
        400: failure('`field` is missing or is not one of the four values.'),
      },
    },
  },
  '/api/analytics/anomalies/load-error-stats': {
    get: {
      tags: ['Analytics'],
      operationId: 'getLoadErrorStats',
      summary: 'Anomalies that look like data-entry errors',
      description: 'Counts of the price anomalies that the AI review explains as a data-entry error (`error-carga`) or a wrong currency (`moneda-erronea`). They are mistakes to report to the source, not overpricing.',
      responses: {
        200: ok('Counts.', object({
          total: integer(),
          byOrganism: rows({ name: text(), count: integer() }, 'Top 8.'),
          bySupplier: rows({ name: text(), count: integer() }, 'Top 6.'),
          byYear: rows({ year: integer(), count: integer() }),
        })),
      },
    },
  },
  '/api/analytics/anticipacion': {
    get: {
      tags: ['Analytics', 'Licitaciones'],
      operationId: 'listTenderForecasts',
      summary: 'Purchases that an organism may repeat soon',
      description: 'Forecast of future purchases by organism and catalogue branch. It comes from the interval between past purchases of the same kind. **It is a statistical estimate, not an official plan.** Rebuilt once a month.\n\n'
        + 'Sorted by the start of the expected window, soonest first.',
      parameters: [
        query('buyer', 'Buyer id. Repeat it or separate with commas for more than one.', { type: 'array', items: { type: 'string' } }, ['60-1']),
        query('rubro', 'Catalogue branch token. It matches the branch and everything below it. Repeat it or separate with commas. See `/api/analytics/anticipacion/facets`.', { type: 'array', items: { type: 'string' } }, ['C3.7.1']),
        query('buyerText', 'Text in the organism name.', { type: 'string', maxLength: 120 }),
        query('rubroText', 'Text in the branch name.', { type: 'string', maxLength: 120 }),
        query('before', 'Only windows that start on or before this ISO date.', { type: 'string', format: 'date' }, '2027-06-30'),
        query('minConfidence', 'Minimum confidence.', { type: 'number', minimum: 0, maximum: 1, default: 0.35 }),
        query('includeElapsed', '`1`: also windows that already ended.', { type: 'string', enum: ['1', 'true'] }),
        limitParam(50, 200),
        query('skip', 'Rows to skip. This endpoint has no `page`.', { type: 'integer', minimum: 0, default: 0 }),
      ],
      responses: {
        400: BAD_NUMBER,
        200: ok('Forecasts.', object({
          rows: rows({
            buyerId: text(), buyerName: text(), rubroNodeId: text('Catalogue branch token.'), rubroLabel: text(), rubroLevel: integer('Depth in the catalogue: 2 is a subfamily and 3 a class.'), rubroAncestors: list(text()),
            evidenceItems: rows({ classificationId: text(), label: text(), count: integer() }, 'Articles behind the forecast.'),
            cadence: object({ medianDays: number('Median days between purchases.'), cvDays: number('Variation of the interval. Lower is more regular.'), seasonalMonths: list(integer(), 'Months 1 to 12.'), eventCount: integer() }),
            lastEventDate: instant(), expectedWindow: object({ start: instant(), end: instant() }), confidence: number('0 to 1.'),
            incumbentSupplier: nullable(object({ id: text(), name: text() }, 'Last usual supplier.')),
            expectedAmount: nullable(object({ currency: text(), p25: number(), p50: number(), unitName: maybeText() }, 'Past **unit price**, not the total of the purchase.')),
            basis: text('`recurrence`.'), generatedAt: instant(),
          }),
          total: integer(), calculatedAt: instant(),
        })),
        503: failure(NOT_BUILT),
      },
    },
  },
  '/api/analytics/anticipacion/facets': {
    get: {
      tags: ['Analytics', 'Licitaciones'],
      operationId: 'listTenderForecastFacets',
      summary: 'Organisms and branches with a forecast',
      description: 'Valid values for `buyer` and `rubro` in `/api/analytics/anticipacion`, with the same default confidence and without elapsed windows.',
      responses: {
        200: ok('Facets.', object({
          buyers: rows({ value: text(), label: text(), count: integer() }),
          rubros: rows({ value: text(), label: text(), count: integer() }),
        })),
      },
    },
  },
  '/api/analytics/competencia': {
    get: {
      tags: ['Analytics'],
      operationId: 'listCompetitionByOrganism',
      summary: 'Purchases with a single bidder, by organism',
      description: 'How many bidders the awarded purchases of each organism had. The site reads the bidders from the official page of each purchase, in nightly batches, so the coverage is partial.\n\n'
        + '`soleRate` is computed only on the purchases whose bidders are known (`withBidders`). When `withLosers` is 0, the organism publishes only the winner: its rate means nothing.',
      parameters: [
        pageParam(), limitParam(25, 100),
        query('sortBy', '`sole`: rate of single bidder. `competition`: lowest rate first. `coverage`: more coverage first. `probed`: more purchases read. `avg`: more bidders on average.', { type: 'string', enum: ['sole', 'competition', 'coverage', 'probed', 'avg'], default: 'sole' }),
        query('all', '`1`: also organisms with too little data for a conclusion.', { type: 'string', enum: ['1'] }),
        query('search', 'Organism name or acronym.', { type: 'string', maxLength: 120 }, 'ANTEL'),
      ],
      responses: {
        200: ok('Organisms.', object({
          rows: rows({
            buyerId: text(), buyerName: text(), universe: integer('Awarded purchases.'), probed: integer('Purchases already read.'), withBidders: integer(), withLosers: integer('Purchases that also list a losing bidder.'),
            soleBidder: integer(), soleRate: maybeNumber('0 to 1, over `withBidders`.'), avgBidders: maybeNumber(), coverage: number('0 to 1.'), conclusive: flag(), calculatedAt: instant(),
          }),
          pagination: pages,
          totals: object({ probed: integer(), withBidders: integer(), sole: integer(), soleRate: maybeNumber(), avgBidders: maybeNumber() }),
          calculatedAt: maybeInstant(),
        })),
      },
    },
  },
  '/api/analytics/dei-signals': {
    get: {
      tags: ['Analytics', 'Suppliers'],
      operationId: 'getIndustrialRegistrySignals',
      summary: 'Small registered companies with large awards',
      description: 'Match between suppliers and the industrial registry of the Ministry of Industry (DEI, MIEM), by RUT. `microBigContracts` lists the micro companies with the largest awarded totals. A large total is a fact, not an irregularity.',
      responses: {
        200: ok('Match summary.', object({
          summary: object({ deiTotal: integer('Companies in the registry.'), matchedSuppliers: integer() }),
          microBigContracts: rows({ supplierId: text(), name: text(), totalValue: number('UYU.'), tamano: maybeText(), actividad: maybeText(), departamento: maybeText() }, 'At most 30.'),
          cachedAt: instant(),
        })),
      },
    },
  },
  '/api/analytics/integrity-signals': {
    get: {
      tags: ['Analytics'],
      operationId: 'listIntegritySignals',
      summary: 'Five management indicators per organism',
      description: 'Five indicators per organism over the last 3 years: `concentration` (part of the money that goes to one supplier), `bursts` (many awards to one supplier in one month), `directAward` (part of the purchases without a tender), '
        + '`expressWindow` (part of the calls with a very short deadline) and `unexplainedPrices` (price anomalies with no explanation).\n\n'
        + 'The level is relative: `watch` starts at percentile 90 of all organisms and `high` at percentile 97, both with an absolute minimum. An organism needs at least 20 contracts. **A signal describes, it does not prove wrongdoing.** Rebuilt daily.',
      parameters: [
        pageParam(), limitParam(25, 100),
        query('sortBy', '`weight` adds up the levels of the five indicators.', { type: 'string', enum: ['weight', 'total', 'contracts', 'concentration', 'bursts', 'express', 'unexplained'], default: 'weight' }),
        sortOrderParam,
        query('signal', 'Only organisms where this indicator is active.', { type: 'string', enum: ['concentration', 'bursts', 'directAward', 'expressWindow', 'unexplainedPrices'] }),
        query('level', '`high` with `signal`: only that level. `watch` with `signal`, or no level: `watch` and `high`. Without `signal` the level is exact and applies to any indicator.', { type: 'string', enum: ['watch', 'high'] }),
        query('buyerId', 'One organism.', { type: 'string' }, '60-1'),
        query('minContracts', 'Only organisms with at least this many contracts in the window.', { type: 'integer', minimum: 0 }),
      ],
      responses: {
        400: BAD_NUMBER,
        200: ok('Organisms.', object({
          organisms: rows({
            buyerId: text(), buyerName: text(), windowStart: instant(), windowEnd: instant(), contracts: integer(), totalUyu: number(), supplierCount: integer(),
            topSupplierName: maybeText(), topSupplierUyu: number(), burstCount: integer(), burstWorstAwards: integer(), burstWorstSupplier: maybeText(), burstWorstMonth: maybeText('`YYYY-MM`.'), burstWorstUyu: number(),
            methodKnown: integer('Purchases with a known procedure.'), directCount: integer(), tenderCount: integer(), otherMethodCount: integer(), callsWithWindow: integer(), expressCalls: integer(), shortestWindowDays: maybeNumber(), unexplainedFlags: integer(),
            signals: rows({ key: text(), level: choice(['none', 'watch', 'high']), value: maybeNumber('Null when there is too little data.'), basis: integer('Cases behind the value.'), populationPercentile: maybeNumber('0 to 1.') }, 'The five indicators.'),
            weight: number(), cutoffs: object({}, 'Limits applied, by indicator.'), calculatedAt: instant(),
          }),
          meta: object({
            windowStart: instant(), windowEnd: instant(), calculatedAt: instant(),
            cutoffs: { type: 'object', description: 'By indicator.', additionalProperties: object({ watch: number(), high: number(), population: integer('Organisms measured.') }) },
            measuredOrganisms: integer(),
          }),
          pagination: totalPages,
        })),
        404: failure('The indicators are not computed yet.'),
      },
    },
  },
  '/api/analytics/mensajes': {
    get: {
      tags: ['Analytics'],
      operationId: 'getMessageSpending',
      summary: 'What the State spends on messages',
      description: 'Spending on advertising, courses, publications and printing, by catalogue code. The four layers do not overlap. Purchases with a proven data-entry error are subtracted and listed in `artifacts`.',
      responses: {
        200: ok('Spending by layer.', object({
          layers: rows({
            key: choice(['publicidad', 'cursos', 'publicaciones', 'impresion']), labelEs: text(), labelEn: text(), noteEs: text(), noteEn: text(), total: number('UYU.'), codes: integer('Catalogue codes in the layer.'), contracts: integer(),
            topArticles: rows({ code: text(), name: text(), total: number() }), topSuppliers: topSpend, topBuyers: topSpend,
          }),
          artifacts: rows({
            ocid: text(), releaseId: text(), layer: text(), code: text(), article: text(), supplierName: text(), buyer: text(), year: integer(), quantity: number(), unitPrice: number(), amount: number('UYU left out.'), reasonEs: text(), reasonEn: text(),
          }, 'Purchases left out, with the reason.'),
          artifactsTotal: number(),
          content: rows({ term: text(), labelEs: text(), labelEn: text(), codes: integer(), total: number(), examples: list({}) }, 'What the catalogue can and cannot name.'),
          catalogueSize: integer(), total: number('UYU.'), codes: integer(), contracts: integer(), byYear: rows({ year: integer(), total: number() }), calculatedAt: instant(),
        })),
        503: failure(NOT_BUILT),
      },
    },
  },
  '/api/analytics/omisos': {
    get: {
      tags: ['Analytics'],
      operationId: 'listMissingAssetDeclarations',
      summary: 'Officials who did not file their asset declaration',
      description: 'Open data of JUTEP, the transparency board: officials who did not present the asset declaration of Law 17.060. It reports the omission only: declarations are secret. The identity document is masked. Reloaded weekly.',
      parameters: [
        pageParam(), limitParam(50, 200),
        query('incisoCode', 'Budget code of the State body.', { type: 'string' }, '81'),
        query('organismo', 'Exact organism name, as in `byOrganism`.', { type: 'string' }, 'INTENDENCIA MUNICIPAL DE CANELONES'),
        query('search', 'Text in the name, the position or the organism. It applies from 3 characters.', { type: 'string', minLength: 3, maxLength: 120 }),
        query('sinceYear', 'Only omissions from this year on.', { type: 'integer', minimum: 1991 }, 2020),
      ],
      responses: {
        400: BAD_NUMBER,
        200: ok('Omissions.', object({
          omisos: rows({ displayName: text(), documentoMasked: text(), cargo: text('Position.'), fechaOmision: instant(), organismo: text(), inciso: text(), incisoCode: text() }),
          byOrganism: rows({ organismo: text(), incisoCode: text(), count: integer() }, 'Top 25.'),
          byYear: rows({ year: integer(), count: integer() }),
          meta: object({ total: integer('Rows that match.'), grandTotal: integer(), organismCount: integer(), sourceUrl: text(), loadedAt: instant() }),
          pagination: totalPages,
        })),
      },
    },
  },
  '/api/analytics/party-comparison': {
    get: {
      tags: ['Analytics'],
      operationId: 'comparePartiesByDepartment',
      summary: 'Purchases of each department by governing party',
      description: 'One row per departmental government and year, with the party that governed then. It is a description of who governed, not a judgement of the party.\n\n'
        + 'The part of direct purchases depends on how many records publish the procedure. Show `methodKnown` next to `directCount`.',
      responses: {
        200: ok('Rows by department and year.', object({
          rows: rows({
            buyerId: text(), year: integer(), total: number('UYU.'), contracts: integer(), totalRecords: integer(), pricedRecords: integer(), directCount: integer(), tenderCount: integer(), otherMethodCount: integer(), methodKnown: integer(),
            top5Share: maybeNumber('Part of the money of the 5 largest suppliers, 0 to 1.'), supplierCount: integer(), anomalyCountRank3: integer('High or critical price anomalies.'),
            party: { type: ['string', 'null'], description: '`FA`, `PN`, `PC` or `CR`. Null when the term is outside the table.' }, partyLabel: maybeText(), partyColor: maybeText(), holder: maybeText('Head of the departmental government.'), termLabel: maybeText(), isTransition: flag('The government changed in that year.'),
          }),
          years: list(integer()), calculatedAt: instant(), source: text(),
        })),
        503: failure(NOT_BUILT),
      },
    },
  },
  '/api/analytics/portal-coverage': {
    get: {
      tags: ['Analytics'],
      operationId: 'getPortalCoverage',
      summary: 'Date from which the purchases are complete',
      description: 'The official monthly feed omits some awarded purchases. The site adds them from the official portal, going back in time each night. From `coveredFrom` on, those purchases are in the data.',
      responses: {
        200: ok('Coverage.', object({ coveredFrom: { type: ['string', 'null'], format: 'date' }, complete: flag('The whole period is covered.') })),
      },
    },
  },
  '/api/analytics/public-accounts': {
    get: {
      tags: ['Analytics'],
      operationId: 'getPublicAccounts',
      summary: 'Income and spending of the State since 1999',
      description: 'Public finances of the Ministry of Economy (MEF) by year, and the part of that spending that this procurement data covers.\n\n'
        + '**Amounts are in millions of current pesos**, except `gdpNominalUyu`, in pesos. The accounts leave out the departmental governments. `coverage` compares only organisms that are in both sources.',
      responses: {
        200: ok('Accounts by year.', object({
          source: object({ page: text(), file: text(), lastMonth: text(), readAt: instant() }),
          gdpSource: object({ name: text(), url: text() }),
          years: rows({
            year: integer(), months: integer('Months with data.'), partial: flag(),
            gc: object({
              ingresos: number(), dgi: number(), bps: number(), comercioExterior: number(), aportesEmpresas: number(), libreDisponibilidad: number(), otrosIngresos: number(),
              egresos: number(), remuneraciones: number(), pasividades: number(), gastosNoPersonales: number(), transferencias: number(), inversiones: number(), intereses: number(), resultado: number(),
            }, 'Central government and social security.'),
            ep: object({ ingresos: number(), remuneraciones: number(), compras: number(), intereses: number(), inversiones: number() }, 'State companies.'),
            dgi: object({ iva: number(), imesi: number(), irpf: number(), iass: number(), irnr: number(), irae: number(), patrimonio: number(), otros: number(), bruto: number(), devoluciones: number() }, 'Taxes.'),
            gdpNominalUyu: maybeNumber('Pesos, not millions.'),
            spending: object({ total: number(), purchasable: number('Spending that goes through purchases.'), slices: rows({ key: text(), amount: number(), share: number() }) }),
            coverage: nullable(object({ year: integer(), visible: number('Amount in this procurement data.'), ofPurchasable: number('0 to 1.'), ofTotal: number('0 to 1.') })),
          }),
        })),
      },
    },
  },
  '/api/analytics/sanciones': {
    get: {
      tags: ['Analytics', 'Suppliers'],
      operationId: 'listSanctionedSuppliers',
      summary: 'Suppliers with a consumer-protection sanction',
      description: 'Suppliers of the State that the consumer-protection office (UDECO) sanctioned, matched by RUT. **The sanction is about consumers, not about a public contract**, and it does not forbid selling to the State. Reloaded weekly.\n\n'
        + 'Fines are in UR (Unidad Reajustable), a unit of account, not pesos.',
      parameters: [
        pageParam(), limitParam(25, 100),
        query('sortBy', '`fines`: larger fines. `spend`: more sold to the State. `sanctions`: more sanctions. `recent`: last sanction.', { type: 'string', enum: ['fines', 'spend', 'sanctions', 'recent'], default: 'fines' }),
        query('rut', 'RUT of the company. Non-digit characters are ignored.', { type: 'string' }, '210003270017'),
        query('tipo', 'Kind of sanction. Exact value.', { type: 'string', enum: ['Multa', 'Apercibimiento', 'Instrucción'] }),
        query('search', 'Company name. It applies from 3 characters.', { type: 'string', minLength: 3, maxLength: 120 }),
        query('onlyFines', '`true`: only companies with a fine.', { type: 'string', enum: ['true'] }),
      ],
      responses: {
        200: ok('Sanctioned suppliers.', object({
          firms: rows({
            rut: text(), razonSocial: text(), nombreComercial: maybeText(), departamento: maybeText(), supplierName: text(), supplierIds: list(text(), 'Supplier records of that RUT.'),
            totalUyu: number('Awarded by the State.'), contracts: integer(), buyers: integer(), onlyDirectAward: flag(), sanctions: integer(), fines: integer(), totalUr: number(), firstSanctionAt: instant(), lastSanctionAt: instant(),
            motivos: list(text(), 'Reasons.'), tipos: list(text()), calculatedAt: instant(),
            detail: rows({ fecha: instant(), tipo: text(), motivo: text(), montoUr: number(), departamento: maybeText() }),
          }),
          meta: object({ sellingToState: integer('Sanctioned companies that sell to the State.'), sanctionedFirmsTotal: integer(), totalStateUyu: number(), totalSanctions: integer(), totalUr: number(), calculatedAt: instant(), sourceUrl: text() }),
          pagination: totalPages,
        })),
        404: failure('The match is not computed yet.'),
      },
    },
  },
  '/api/analytics/sentencias': {
    get: {
      tags: ['Analytics'],
      operationId: 'listJudicialSpending',
      summary: 'Budget for lost lawsuits, 2011 to 2021',
      description: 'Budget credit for court rulings, settlements, *amparo* actions and severance, from the open data of the Planning and Budget Office (OPP). The dataset ends in 2021 and names no lawsuit.\n\n'
        + 'Two traps: some years are partial (`meta.partialYears`), and the source reports zero execution for 2019 to 2021 (`meta.yearsWithoutExecution`), which means "not reported".\n\n'
        + 'The filters apply only to `rows`. `series`, `byCategory`, `byOrganismo` and `meta` always cover the whole dataset.',
      parameters: [
        query('year', 'Budget year of the rows.', { type: 'integer', minimum: 2011, maximum: 2021 }, 2021),
        query('category', 'Kind of payment.', { type: 'string', enum: ['sentencia', 'acuerdo', 'amparo', 'indemnizacion'] }),
        query('organismo', 'Exact organism name, as in the rows.', { type: 'string' }, 'Diversos Créditos'),
        query('sortBy', '`vigente`: approved credit. `ejecutado`: executed. `recent`: last year first.', { type: 'string', enum: ['vigente', 'ejecutado', 'recent'], default: 'vigente' }),
        query('view', '`rows`: return only `rows` and `pagination`.', { type: 'string', enum: ['rows'] }),
        pageParam(), limitParam(50, 200),
      ],
      responses: {
        400: BAD_NUMBER,
        200: ok('Judicial spending. Pesos of each year, except the fields that end in `Real`.', object({
          series: rows({
            year: integer(), judicialVigente: number(), judicialVigenteReal: number(), judicialEjecutado: number(), indemnizacionVigente: number(), indemnizacionVigenteReal: number(), indemnizacionEjecutado: number(),
            executionAvailable: flag(), partial: flag(), fileRows: integer(), fileOrganismos: integer(), fileVigente: number(), judicialRows: integer(), fullySpentRows: integer(), rowsWithExecution: integer(), shareOfBudget: number('0 to 1.'),
          }),
          byCategory: rows({ key: text(), vigente: number(), vigenteReal: number(), ejecutado: number(), rows: integer(), years: list(integer()) }),
          byOrganismo: rows({ key: text(), vigente: number(), vigenteReal: number(), ejecutado: number(), rows: integer(), years: list(integer()) }, 'At most 30.'),
          rows: rows({
            rowKey: text(), year: integer(), organismoCodigo: integer(), organismo: text(), ueCodigo: integer(), unidadEjecutora: text(), objectCode: text(), objectLabel: text(), category: text(), judicial: flag(),
            objectNames: list(text()), creditoVigente: number(), ejecutado: number(), sourceRows: integer(), loadedAt: instant(),
          }),
          meta: object({
            firstYear: integer(), lastYear: integer(), totalVigente: number(), totalVigenteReal: number(), totalIndemnizacion: number(), solidFirst: object({ year: integer(), vigenteReal: number() }, 'First comparable year.'), solidLast: object({ year: integer(), vigenteReal: number() }, 'Last comparable year.'), solidYears: list(integer(), 'Years you can compare.'), partialYears: list(integer()), yearsWithoutExecution: list(integer()),
            datasetEndsAt: integer(), sourceUrl: text(), loadedAt: instant(),
          }),
          pagination: totalPages,
        })),
        404: failure('The dataset is not loaded yet.'),
      },
    },
  },
  '/api/analytics/spending-trend': {
    get: {
      tags: ['Analytics'],
      operationId: 'getSpendingTrend',
      summary: 'Spending by year, in real terms, with the reasons',
      description: 'The yearly series to use for "did spending go up?". It separates inflation, organisms that enter the data and real change. `/api/dashboard/spending-trends` gives only the nominal series.\n\n'
        + 'Do not compare a year with `partial: true`. Rebuilt daily. The answer is about 170 KB: for one year use `/api/analytics/spending-trend/{year}`.',
      responses: {
        200: ok('One entry per year.', object({ years: rows(trendYear), calculatedAt: instant(), method: trendMethod })),
        503: failure(NOT_BUILT),
      },
    },
  },
  '/api/analytics/spending-trend/{year}': {
    get: {
      tags: ['Analytics'],
      operationId: 'getSpendingTrendYear',
      summary: 'Spending of one year, with the reasons',
      description: 'One year of `/api/analytics/spending-trend`, plus the neighbour years with data.',
      parameters: [path('year', 'Four-digit year.', '2024', { type: 'integer', minimum: 2002, maximum: 2100 })],
      responses: {
        200: ok('The year.', object({ ...trendYear, indexable: flag('The year is complete enough for a public page.'), calculatedAt: instant(), prevYear: { type: ['integer', 'null'] }, nextYear: { type: ['integer', 'null'] }, method: trendMethod })),
        404: failure('The year is not valid or has no data.'),
      },
    },
  },
  '/api/analytics/supplier-types': {
    get: {
      tags: ['Analytics', 'Suppliers'],
      operationId: 'getSpendingBySupplierType',
      summary: 'Spending by kind of supplier',
      description: 'Awarded amount by kind of supplier: company, public body, person, cooperative, media outlet and others. An AI model assigned the kind from the name. It covers only the classified suppliers, which are the largest ones: `share` is over that group, not over all the spending.',
      responses: {
        200: ok('Kinds of supplier.', object({
          types: rows({ category: choice([...SUPPLIER_CATEGORIES, 'otro']), spend: number('UYU.'), suppliers: integer(), share: number('0 to 1.') }),
          totalSpend: number('UYU of the classified suppliers.'), totalSuppliers: integer(), meta: object({ basis: text(), spendField: text() }),
        })),
        503: failure(NOT_BUILT),
      },
    },
  },
  '/api/analytics/topics/{key}': {
    get: {
      tags: ['Analytics'],
      operationId: 'getSpendingTopic',
      summary: 'Public spending on one policy topic',
      description: 'Purchases that match a public list of terms, with totals by organism, supplier, category and governing party. `topic` returns the terms, the rejected terms and the reason of each one, so you can repeat the search.\n\n'
        + 'Most purchases of the topic have no published amount: read `coverage` before you quote `total`. Rebuilt weekly.',
      parameters: [topicKey],
      responses: {
        200: ok('The topic.', object({
          stats: object({
            topicKey: text(), slug: text(), total: number('UYU of the purchases with an amount.'), contracts: integer(), contractsWithAmount: integer(), contractsWithoutAmount: integer(), coverage: number('Part of the purchases with an amount, 0 to 1.'),
            candidates: integer(), discarded: integer(), buyers: integer(), suppliers: integer(), buyersTotalSpend: number('All the spending of those organisms, UYU.'), overallShareBp: number('Share of that spending, in basis points: 1 is 0.01%.'), minYear: integer(), maxYear: integer(),
            byYear: rows({ year: integer(), total: number(), contracts: integer(), withoutAmount: integer() }),
            byBuyer: rows({ buyerId: text(), buyerName: text(), total: number(), contracts: integer(), buyerTotalSpend: number(), shareBp: number(), party: maybeText(), partyLabel: maybeText(), jurisdiction: maybeText(), minYear: integer(), maxYear: integer() }),
            bySupplier: rows({ supplierId: text(), name: text(), total: number(), contracts: integer(), buyers: integer() }),
            byCategory: rows({ category: choice(TOPIC_CATEGORIES), total: number(), contracts: integer() }),
            byParty: rows({ party: text(), partyLabel: text(), total: number(), contracts: integer(), organisms: integer(), weightedShareBp: maybeNumber(), medianShareBp: maybeNumber() }),
            topContracts: rows({ ...topicContract, supplierName: maybeText() }, 'At most 60.'), recent: rows(topicContract), openCalls: list({ type: 'object' }, 'Calls of the topic that still receive offers.'),
            aiModel: maybeText(), aiVerdicts: integer(), rulesVersion: text(), calculatedAt: instant(),
          }),
          topic: object({
            key: text(), slug: text(), labelEs: text(), labelEn: text(), dekEs: text(), dekEn: text(),
            terms: rows({ term: text(), strength: choice(['strong', 'weak'], 'A weak term needs a second proof.'), note: maybeText() }), rejectedTerms: rows({ term: text(), note: text() }),
            categories: rows({ key: text(), labelEs: text(), labelEn: text(), isRejection: flag() }), catalogCodes: rows({ code: text(), name: text() }), sources: rows({ label: text(), url: text() }),
          }),
        })),
        404: failure('The topic does not exist or is not computed yet.'),
      },
    },
  },
  '/api/analytics/topics/{key}/contracts': {
    get: {
      tags: ['Analytics', 'Contracts'],
      operationId: 'listTopicContracts',
      summary: 'Purchases of one policy topic',
      description: 'The purchases behind `/api/analytics/topics/{key}`, with the terms that matched and the reason of the AI review when there is one.',
      parameters: [
        topicKey, pageParam(10000), limitParam(25, 100),
        query('sort', 'Sort order.', { type: 'string', enum: ['amount', 'recent', 'year'], default: 'amount' }),
        query('year', 'Source year.', { type: 'integer' }, 2023),
        query('buyerId', 'Exact buyer id.', { type: 'string' }, '98-1'),
        query('supplierId', 'Exact supplier id.', { type: 'string' }, 'R/214795740010'),
        query('category', 'Category of the topic.', { type: 'string', enum: TOPIC_CATEGORIES }),
        query('party', 'Party that governed the organism on that date.', { type: 'string', enum: PARTIES }),
        query('hasAmount', '`1`: only purchases with an amount.', { type: 'string', enum: ['1'] }),
        query('rejected', '`1`: return the discarded candidates instead of the purchases of the topic.', { type: 'string', enum: ['1', 'true'] }),
      ],
      responses: {
        400: BAD_NUMBER,
        200: ok('A page of purchases.', object({
          items: rows({
            ...topicContract, suppliers: rows({ id: text(), name: text() }), mandateHolder: maybeText(), isTransition: flag(),
            hits: rows({ term: text(), strength: text(), snippet: text() }, 'Terms that matched.'), ai: nullable(object({ reason: text(), confidence: number() })),
          }),
          pagination: pages,
        })),
        404: failure('The topic does not exist.'),
      },
    },
  },
  '/api/analytics/tribunal-cuentas': {
    get: {
      tags: ['Analytics'],
      operationId: 'listAuditCourtResolutions',
      summary: 'Resolutions of the Court of Accounts about purchases',
      description: 'Resolutions of the *Tribunal de Cuentas* about purchases, linked to the purchase that they name. **The data does not say whether the Court objected to the spending**: that is only in the PDF (`pdfUrl`). The site reads the archive in nightly batches, so it is partial (`range`).',
      parameters: [
        pageParam(), limitParam(25, 100),
        query('search', 'Text in the organism, the opening of the resolution or the purchase title. Every word must appear.', { type: 'string', maxLength: 120 }, 'casinos'),
        query('all', '`1`: also resolutions with no linked purchase. Default: only linked ones.', { type: 'string', enum: ['1'] }),
      ],
      responses: {
        200: ok('Resolutions.', object({
          rows: rows({
            tcrId: integer(), date: text('`DD/MM/YYYY`, as published.'), resolvedAt: instant(), organism: text(), organismPath: text(), organismKey: text(), subject: text(), expediente: maybeText('File number.'), visto: maybeText('Opening text of the resolution.'), pdfUrl: maybeText(), sourceUrl: text(), exists: flag(), isProcurement: flag(),
            procurementMethod: maybeText(), procurementNumber: maybeText(), procurementYear: { type: ['integer', 'null'] }, procurementTitle: maybeText(),
            matchedOcid: maybeText('Linked purchase.'), matchedCompraId: maybeText(), matchedBuyerName: maybeText(), matchCandidates: integer('Purchases that fit the name. The site links only when it is 1.'),
          }),
          pagination: pages,
          totals: object({ probed: integer('Record numbers read.'), exists: integer(), procurement: integer(), named: integer(), linked: integer(), ambiguous: integer() }),
          range: object({ from: maybeInstant(), to: maybeInstant() }, 'Dates of the oldest and newest resolution read.'),
        })),
      },
    },
  },

  // ---- Compras y llamados ----
  '/api/contracts/{id}/features': {
    get: {
      tags: ['Contracts'],
      operationId: 'getContractItemFeatures',
      summary: 'Item details that the feed omits',
      description: 'Details of each item that only the official page shows: features such as size or presentation, exact quantity, net unit price and total **with taxes**. The amounts of the rest of this API have no taxes.\n\n'
        + 'The first call for a purchase reads the official page and stores the answer, so it can take some seconds. `transient: true` means that the official page failed: retry later.',
      parameters: [
        path('id', 'Release id, ocid or Mongo `_id`, as in `/api/contracts/{id}`.', 'adjudicacion-496833'),
        query('cached', '`1`: return only what is already stored and never read the official page. `data` is null when there is nothing.', { type: 'string', enum: ['1'] }),
      ],
      responses: {
        200: ok('Item details.', nullable(object({
          compraId: text(), source: choice(['adjudicacion', 'llamado'], 'Page that gave the data.'),
          items: rows({
            nro: integer('Item number.'), features: rows({ name: text(), value: text() }), variation: text('Variation note. Optional.'), quantity: number('Exact. The feed cuts it to an integer.'), quantityUnit: text(),
            netUnitPrice: object({ amount: number(), currency: text() }, 'Without taxes.'), grossTotal: object({ amount: number(), currency: text() }, 'Line total with taxes.'),
          }),
          object: maybeText('Purpose of the purchase, as published.'), total: nullable(object({ amount: number(), currency: text() }, 'Official total with taxes.')), transient: flag('Present when the official page failed.'),
        }))),
        400: failure('The id is not valid.'),
        404: failure('The contract does not exist.'),
      },
    },
  },
  '/api/open-calls/{compraId}/estimate': {
    get: {
      tags: ['Licitaciones'],
      operationId: 'estimateOpenCall',
      summary: 'Reference amount for a call',
      description: 'Quantity of each item times the usual awarded unit price (percentiles 25 and 50) of the same catalogue code and unit. It is a historical reference without taxes, **not the official budget** and not a recommended offer. Read `coverage`: items with no price history are not in the totals.',
      parameters: [path('compraId', 'Purchase id of the call.', '1352393')],
      responses: {
        200: ok('Estimate.', object({
          items: rows({
            description: text(), classificationId: maybeText(), quantity: maybeNumber(), unitName: maybeText(), matched: flag(), reason: choice(['no-baseline', 'no-quantity'], 'Present when `matched` is false.'), currency: maybeText(),
            unitP25: maybeNumber(), unitP50: maybeNumber(), unitP75: maybeNumber(), n: { type: ['integer', 'null'], description: 'Past awards behind the price.' }, lineLow: maybeNumber('Quantity × p25.'), lineTypical: maybeNumber('Quantity × p50.'),
          }),
          totals: rows({ currency: text(), low: number(), typical: number(), lines: integer() }, 'One row per currency. Do not add them.'),
          coverage: object({ estimated: integer(), total: integer(), noBaseline: integer(), noQuantity: integer() }, 'Number of items.'),
        })),
        404: failure('The call does not exist.'),
      },
    },
  },
  '/api/open-calls/{compraId}/recent-awards': {
    get: {
      tags: ['Licitaciones'],
      operationId: 'listRecentAwardsForCall',
      summary: 'Who won the same articles before',
      description: 'For each article of the call, the last 5 awarded purchases of the same catalogue code by any organism, with the winner and the unit price.',
      parameters: [path('compraId', 'Purchase id of the call.', '1352393')],
      responses: {
        200: ok('Past purchases by article.', object({
          articles: rows({
            code: text(), label: text(),
            purchases: rows({ id: text('Release id.'), ocid: text(), compraId: text(), date: instant(), buyerName: text(), supplierName: maybeText(), supplierId: maybeText(), quantity: maybeNumber(), unitName: maybeText(), unitAmount: maybeNumber('Without taxes.'), currency: maybeText() }),
          }, 'At most 8 articles.'),
          truncated: nullable(object({ shown: integer(), total: integer() }, 'Present when the call has more articles.')),
        })),
        404: failure('The call does not exist.'),
      },
    },
  },

  // ---- Fichas de proveedor y organismo ----
  '/api/suppliers/{id}/competencia': {
    get: {
      tags: ['Suppliers'],
      operationId: 'getSupplierCompetition',
      summary: 'Win rate and usual rivals of a supplier',
      description: 'How often the supplier wins the purchases where it bids, and who else bids. It covers only the purchases whose bidders the site already read (at most 500), so it is a sample.',
      parameters: [path('id', 'Supplier id or 12-digit RUT. Encode the slash: `R%2F211203010017`.', '211203010017')],
      responses: {
        200: ok('Sample of competition.', object({
          available: flag(), reason: choice(['no-rut', 'not-seen'], 'Present when `available` is false.'), probed: integer('Purchases in the sample.'), wins: integer(), winRate: number('0 to 1.'), soleBidder: integer('Purchases where it bid alone.'), avgRivals: number(),
          rivals: rows({ name: text(), rut: text(), times: integer('Purchases where both bid.'), supplierId: maybeText() }, 'Top 8.'),
        })),
      },
    },
  },
  '/api/suppliers/dei-map': {
    get: {
      tags: ['Suppliers'],
      operationId: 'listIndustrialSuppliersMap',
      summary: 'Map of industrial suppliers',
      description: 'Suppliers in the industrial registry of the Ministry of Industry (DEI, MIEM), with coordinates. It returns every point in one answer of about 700 KB.',
      responses: {
        200: ok('Points.', object({
          points: rows({ supplierId: text(), name: text(), rut: text(), tamano: maybeText('Company size.'), departamento: maybeText(), actividad: maybeText(), lat: number(), lng: number(), totalValue: number('Awarded, UYU.') }),
          cachedAt: instant(),
        })),
      },
    },
  },
  '/api/buyers/{id}/news': {
    get: {
      tags: ['Buyers'],
      operationId: 'listBuyerNews',
      summary: 'Press about an organism',
      description: 'Articles that a news search returned for the organism, refreshed at night. Nobody curates the list. An empty list with a `fetchedAt` means that nothing relevant appeared. A null `fetchedAt` means that the site has not searched yet.',
      parameters: [path('id', 'Buyer id.', '60-1')],
      responses: {
        200: ok('Articles.', object({ items: rows({ title: text(), link: text(), source: text(), publishedAt: instant() }), fetchedAt: maybeInstant(), buyerName: maybeText() })),
      },
    },
  },
  '/api/buyers/{id}/tcr': {
    get: {
      tags: ['Buyers'],
      operationId: 'listBuyerAuditCourtResolutions',
      summary: 'Court of Accounts resolutions about an organism',
      description: 'Last 10 resolutions of the *Tribunal de Cuentas* about purchases of the organism. The match is by name, so `total` means "at least". It is **not** a count of irregularities. An unknown organism gives an empty list, not a 404.',
      parameters: [path('id', 'Buyer id.', '60-1')],
      responses: {
        200: ok('Resolutions.', object({
          items: rows({ tcrId: integer(), date: text(), subject: text(), expediente: maybeText(), visto: maybeText(), pdfUrl: maybeText(), sourceUrl: text(), procurementTitle: maybeText(), matchedOcid: maybeText() }),
          total: integer(), matchedOn: maybeText('Name used for the match.'),
        })),
      },
    },
  },

  // ---- Contactos ----
  '/api/contacts': {
    get: {
      tags: ['Contacts'],
      operationId: 'listSupplierContacts',
      summary: 'Directory of supplier contacts',
      description: 'Contact data of companies that sell or are registered to sell to the State. It comes from public sources: company websites, Google Maps and the RUPE and MIEM registries. Each email and phone names its source. '
        + 'The site finds many of them automatically, so check a value before you use it.\n\n'
        + 'By default the list also holds records with **no email**. Send `origen=con-email` for the deliverable ones. For the contacts of public organisms use `/api/contactos`.',
      parameters: [...contactFilters, ...contactSortParams, pageParam(), limitParam(25, 100)],
      responses: { 200: ok('A page of contacts.', object({ contacts: list(supplierContact), pagination: totalPages })), 429: LIMITED },
    },
  },
  '/api/contacts/export': {
    get: {
      tags: ['Contacts'],
      operationId: 'exportSupplierContacts',
      summary: 'Download the supplier contacts',
      description: `Same filters and order as \`/api/contacts\`, without pages. ${EXPORT_NOTE}`,
      parameters: [...contactFilters, ...contactSortParams, formatParam],
      responses: exportResponses,
    },
  },
  '/api/contacts/rubros': {
    get: {
      tags: ['Contacts'],
      operationId: 'listContactCategories',
      summary: 'Catalogue items to filter contacts by',
      description: 'The 150 most frequent catalogue items among the suppliers of the directory. Send `classificationId` as `rubro` to the other contact endpoints.',
      responses: { 200: ok('Items.', object({ rubros: rows({ classificationId: text(), label: text(), count: integer('Suppliers.') }) })) },
    },
  },
  '/api/contacts/map': {
    get: {
      tags: ['Contacts'],
      operationId: 'listContactsInMap',
      summary: 'Suppliers inside a map area',
      description: 'Suppliers with coordinates inside a rectangle, nearest to the center first. The six coordinates are required. When `west` is larger than `east`, the area crosses the 180° meridian.',
      parameters: [
        requiredQuery('lat', 'Latitude of the center.', { type: 'number', minimum: -90, maximum: 90 }, -34.9),
        requiredQuery('lng', 'Longitude of the center.', { type: 'number', minimum: -180, maximum: 180 }, -56.16),
        requiredQuery('south', 'South edge.', { type: 'number' }, -34.95),
        requiredQuery('west', 'West edge.', { type: 'number' }, -56.25),
        requiredQuery('north', 'North edge.', { type: 'number' }, -34.85),
        requiredQuery('east', 'East edge.', { type: 'number' }, -56.05),
        query('limit', 'Maximum points.', { type: 'integer', minimum: 100, maximum: 1500, default: 800 }),
        ...contactFilters,
      ],
      responses: {
        200: ok('Points.', object({
          points: rows({ supplierId: text(), rut: maybeText(), name: text(), lat: number(), lng: number(), locality: maybeText(), address: maybeText(), placeSource: maybeText(), rubro: maybeText(), neverAwarded: flag(), rupeEstado: maybeText() }),
          loaded: integer(), truncated: flag('The area has more suppliers than `limit`.'), scan: object({ center: object({ lat: number(), lng: number() }), radiusMeters: number() }),
        })),
        400: failure('A coordinate is missing or is not valid.'),
        429: LIMITED,
      },
    },
  },
  '/api/contacts/map-detail': {
    get: {
      tags: ['Contacts'],
      operationId: 'getSupplierContact',
      summary: 'Contact card of one supplier',
      description: 'Every contact of one supplier, its RUPE and industrial registry records, and a summary of what it sold to the State.',
      parameters: [requiredQuery('supplierId', 'Supplier id, as in `/api/contacts`. Encode the slash.', { type: 'string', maxLength: 180 }, 'R/211532700013')],
      responses: {
        200: ok('The card.', object({
          supplierId: text(), rut: maybeText(), name: text(), rubro: maybeText(), rubros: catalogShare,
          emails: rows({ email: text(), source: text(), sourceUrl: maybeText(), mxValid: flag() }), phones: rows({ phone: text(), source: text(), sourceUrl: maybeText() }),
          website: maybeText(), websiteSource: maybeText(), websiteSourceUrl: maybeText(), contactFormUrl: maybeText(), socialLinks: list({ type: 'object' }),
          locality: maybeText(), address: maybeText(), websiteAddress: maybeText(), placeSource: maybeText(), hours: maybeText(), mapsUrl: maybeText(), lat: maybeNumber(), lng: maybeNumber(), methods: list(text()), neverAwarded: flag(), rupeEstado: maybeText(),
          dei: nullable(object({}, 'Industrial registry record.')), rupe: rupeRecord,
          procurement: nullable(object({
            totalContracts: integer(), years: list(integer()), yearCount: integer(), buyers: rows({ id: text(), name: text() }, 'At most 6.'), buyerCount: integer(), avgContractValue: number(), totalValue: number('UYU.'),
            directAwardCount: integer(), tenderAwardCount: integer(), onlyDirectAward: flag(), items: list({ type: 'object' }, 'At most 8.'), topCategories: list({}, 'At most 8.'), lastUpdated: instant(),
          }, 'Null when it never won an award.')),
          meta: object({ contactUpdatedAt: maybeInstant(), mapsEnrichedAt: maybeInstant() }),
        })),
        400: failure('`supplierId` is missing or too long.'),
        404: failure('The supplier is not in the directory.'),
        429: LIMITED,
      },
    },
  },
  '/api/contactos': {
    get: {
      tags: ['Contacts', 'Buyers'],
      operationId: 'listBuyerContacts',
      summary: 'Purchasing contacts of public organisms',
      description: 'Email and phone of the purchasing office of each organism, as the organism published them in its calls. For the contacts of suppliers use `/api/contacts`.',
      parameters: [...buyerContactFilters, pageParam(), limitParam(25, 50)],
      responses: {
        400: BAD_NUMBER,
        200: ok('A page of contacts.', object({
          contacts: rows({
            organismId: text('Buyer id.'), organismName: text(), group: maybeText('Label of the organism group.'), contactName: maybeText(), email: maybeText(), emails: list(text(), 'Every address it published.'), telephone: maybeText(), faxNumber: maybeText(), llamadosCount: integer('Published calls.'),
          }),
          groups: rows({ key: text('Value for `grupo`.'), label: text(), labelEn: text() }),
          pagination: totalPages,
        })),
        429: LIMITED,
      },
    },
  },
  '/api/contactos/export': {
    get: {
      tags: ['Contacts', 'Buyers'],
      operationId: 'exportBuyerContacts',
      summary: 'Download the purchasing contacts',
      description: `Same filters as \`/api/contactos\`, without pages. ${EXPORT_NOTE}`,
      parameters: [...buyerContactFilters, formatParam],
      responses: exportResponses,
    },
  },

  // ---- Investigaciones ----
  '/api/casos': {
    get: {
      tags: ['Investigations'],
      operationId: 'listCases',
      summary: 'Case files about public money',
      description: 'Index of case files: court cases, audits, late works and public debates, each one with its published sources. Two themes are built by a job from official records: `gasto-observado` (spending that an organism repeated after an objection) and `tribunal-de-cuentas`.\n\n'
        + 'An unknown `theme` or `kind` gives an empty list. The list has no computed money: `amountReported` is the text of the sources. Amounts of this data are in `/api/casos/{slug}`.',
      parameters: [
        query('theme', 'Theme.', { type: 'string', enum: CASO_THEMES }),
        query('kind', 'Kind of status.', { type: 'string', enum: CASO_KINDS }),
        query('q', 'Text. Every word must appear.', { type: 'string' }, 'hospital'),
        pageParam(),
        query('perPage', 'Items per page.', { type: 'integer', minimum: 1, maximum: 60, default: 24 }),
        query('summary', '`1`: only themes and totals, with an empty `items`.', { type: 'string', enum: ['1', 'true'] }),
      ],
      responses: {
        200: ok('A page of case files.', object({
          items: rows({
            slug: text(), emoji: text(), theme: choice(CASO_THEMES), period: maybeText(), statusKind: choice(CASO_KINDS), status: choice(CASO_STATUSES), amountReported, organisms: list(text()),
            feedCoverage: choice(['likely', 'partial', 'unlikely'], 'Whether this data can show the purchases of the case.'), hasQuery: flag('The file has a match with this data.'), sourceCount: integer(), investigationPath, ...bilingual({ title: text(), dek: text('Summary.') }),
          }),
          total: integer('Files that match.'), totalAll: integer(), page: integer(), perPage: integer(), totalPages: integer(), sourceTotal: integer('Sources of all the files.'), matchingSourceTotal: integer(),
          themes: rows({ key: text(), emoji: text(), count: integer(), ...bilingual({ label: text(), dek: text() }) }), meta: object({ moneyBasis: text() }),
        })),
        503: failure('The files of that theme could not be read. Retry later.'),
      },
    },
  },
  '/api/casos/{slug}': {
    get: {
      tags: ['Investigations'],
      operationId: 'getCase',
      summary: 'One case file, with sources and spending',
      description: 'The full file and its match with this data. `crossRef` is what the State bought from the named organisms and suppliers in the period. **It is context, not the amount of the case and not proof of wrongdoing.** Read `caveat` and quote the `sources`.',
      parameters: [path('slug', 'Slug from `/api/casos`.', 'cierre-manicomios-prorrogado-2029')],
      responses: {
        200: ok('The case file.', object({
          slug: text(), emoji: text(), theme: text(), themeMeta: object({}, 'Theme labels.'), period: maybeText(), statusKind: choice(CASO_KINDS), status: choice(CASO_STATUSES), amountReported, organisms: list(text()), suppliersNamed: list(text()), feedCoverage: text(), investigationPath,
          ...bilingual({ title: text(), dek: text(), contexto: text('Background.'), hallazgo: text('Finding.'), statusNote: text('Where it stands.'), porQueImporta: text('Why it matters.'), caveat: text('Limits of the data.') }),
          sources: rows(source), related: list({ type: 'object' }, 'At most 8 files of the theme.'),
          crossRef: nullable(object({
            kpis, byYear: spendByYear, suppliers: spendSuppliers, buyers: rows({ id: text(), name: text(), value: number('UYU.'), count: integer() }, 'At most 8.'), categories: spendCategories, ledger: ledger(30),
          }, 'Null when this data cannot show the case.')),
          explorerQuery: nullable(object({}, 'Filters that reproduce the match in `/api/contracts`.')), scope: object({ search: maybeText(), buyerCount: integer(), suppliers: list(text()), yearFrom: { type: ['integer', 'null'] }, yearTo: { type: ['integer', 'null'] } }, 'Filters of the match. Absent when there is none.'), meta: spendMeta,
        })),
        404: failure('The case file does not exist.'),
        503: failure('The file could not be read. Retry later.'),
      },
    },
  },
  '/api/curros': {
    get: {
      tags: ['Investigations'],
      operationId: 'listCourtCases',
      summary: 'Corruption cases with purchases in this data',
      description: 'A short list of cases that reached the courts or an audit and whose companies appear in this data. `total` is **everything** that the named companies were awarded in the period, not the questioned amount.',
      responses: {
        200: ok('Cases.', object({
          items: rows({
            slug: text(), emoji: text(), period: text(), status: choice(CURRO_STATUSES), amountReported, investigationPath, sourceCount: integer(), sources: rows(source), ...bilingual({ title: text(), dek: text(), statusNote: text('Where the case stands.') }), total: number('UYU.'), count: integer('Purchases.'),
          }),
          count: integer(),
        })),
      },
    },
  },
  '/api/curros/{slug}': {
    get: {
      tags: ['Investigations'],
      operationId: 'getCourtCase',
      summary: 'One corruption case, with its purchases',
      description: 'The case, its sources and the purchases of the named companies. The totals cover everything that those companies were awarded, not the questioned amount. Read `status` before you name a person: an investigation is not a conviction.',
      parameters: [path('slug', 'Slug from `/api/curros`.', 'buena-estrella-asse-limpieza')],
      responses: {
        200: ok('The case.', object({
          slug: text(), emoji: text(), period: text(), status: choice(CURRO_STATUSES), amountReported, investigationPath, ...bilingual({ title: text(), dek: text(), hallazgo: text('Finding, with its source.'), statusNote: text(), caveat: text('Limits of the data.') }), sources: rows(source),
          kpis, byYear: spendByYear, suppliers: spendSuppliers, categories: spendCategories, ledger: ledger(40), related: list({ type: 'object' }), meta: spendMeta,
        })),
        404: failure('The case does not exist.'),
      },
    },
  },
  '/api/recopilatorios': {
    get: {
      tags: ['Investigations'],
      operationId: 'listEventSpending',
      summary: 'Spending on public events',
      description: 'What the State bought for recurring events, such as the Montevideo Carnival. It adds up only the purchase lines that name the event, so the real cost can be higher.',
      responses: {
        200: ok('Events.', object({ items: rows({ slug: text(), emoji: text(), period: text(), ...bilingual({ title: text(), dek: text(), note: text('Limits of the sum.') }), total: number('UYU.'), count: integer('Purchases.') }) })),
      },
    },
  },
  '/api/recopilatorios/{slug}': {
    get: {
      tags: ['Investigations'],
      operationId: 'getEventSpending',
      summary: 'Spending on one public event',
      description: 'Purchases of one event, by year, supplier and item. It adds up only the lines that name the event.',
      parameters: [path('slug', 'Slug from `/api/recopilatorios`.', 'carnaval-montevideo', { type: 'string', enum: ['carnaval-montevideo', 'semana-criolla', 'desfile-de-llamadas'] })],
      responses: {
        200: ok('The event.', object({
          slug: text(), emoji: text(), period: text(), ...bilingual({ title: text(), dek: text(), note: text() }), kpis, byYear: spendByYear, suppliers: spendSuppliers, categories: spendCategories, ledger: ledger(100), related: list({ type: 'object' }),
          meta: object({ supplierValueBasis: text(), categoryValueBasis: text(), totalExcludesAbove: number(), amountBasis: text() }),
        })),
        404: failure('The event does not exist.'),
      },
    },
  },
  '/api/investigaciones/diario': {
    get: {
      tags: ['Investigations'],
      operationId: 'listDailyNotes',
      summary: 'Daily notes: one measured finding per day',
      description: 'Short notes that a job publishes when a measured finding passes the checks. An AI model writes the text from the figures and a verifier compares them. Withdrawn notes are not in the list: `withdrawn` counts them and `/api/investigaciones/diario/correcciones` gives the reasons.',
      parameters: [
        pageParam(), limitParam(20, 48),
        query('lane', 'Kind of finding: spending peak, new supplier, concentration in one item, unexplained price, single bidder, price jump, repeated objected spending or repeated direct purchase.', { type: 'string', enum: DAILY_LANES }),
      ],
      responses: { 200: ok('A page of notes.', object({ items: rows(dailyNote), withdrawn: integer('Notes withdrawn after publication.'), pagination: pages })) },
    },
  },
  '/api/investigaciones/diario/{slug}': {
    get: {
      tags: ['Investigations'],
      operationId: 'getDailyNote',
      summary: 'One daily note',
      description: 'The note with its figures, their origin and the filters that reproduce it. **A withdrawn note returns 200** with only `slug`, `dayKey` and `withdrawn`: check that field before you quote it.',
      parameters: [path('slug', 'Slug from `/api/investigaciones/diario`. It starts with the date.', '2026-12-24-azucar-sobre')],
      responses: {
        200: ok('The note, or the withdrawal notice.', object({
          ...dailyNote, subjectKey: text(), periodFrom: instant(), periodTo: instant(), measuredOn: text('`YYYY-MM-DD`.'),
          facts: rows({ label: text(), value: text('As written in the note.'), raw: { description: 'The measured value.' }, provenance: text('Field of the database.') }),
          query: object({}, 'Measurement.'), reproduce: text('Command that repeats the measurement.'), ai: object({ provider: text(), model: text(), generatedAt: instant() }), explorerQuery: object({}, 'Filters for `/api/contracts`.'),
          withdrawn: choice(WITHDRAWN_REASONS, 'Present only when the note was withdrawn.'),
        })),
        404: failure('The note does not exist.'),
      },
    },
  },
  '/api/investigaciones/diario/correcciones': {
    get: {
      tags: ['Investigations'],
      operationId: 'listDailyNoteCorrections',
      summary: 'Withdrawn daily notes and why',
      description: 'Notes that the site withdrew because the finding was wrong. `mixed-price`: the price mixed different products. `shared-amount`: the amount belonged to more than one supplier. `wide-window`: the period was too long. `not-first`: it was not the first case. `wrong-total`: the amount was wrong.',
      responses: {
        200: ok('Withdrawn notes by reason.', object({ total: integer(), groups: rows({ reason: choice(WITHDRAWN_REASONS), items: rows({ slug: text(), dayKey: text(), subject: text() }) }) })),
      },
    },
  },
  '/api/info-requests': {
    get: {
      tags: ['Investigations'],
      operationId: 'listInformationRequests',
      summary: 'Information requests that the site sent',
      description: 'Every request that the site sent to an organism under the access-to-information law (18.381), newest first, 20 per page. A request asks for the documents of up to 20 purchases with a price above the usual maximum and no clear explanation. **It accuses nobody.** `expired` means that the last day passed. `overdue` also means that the mailbox was read in the last two days and has no answer.',
      parameters: [
        pageParam(),
        query('status', '`waiting`: within the term. `late`: the last day passed. `replied`: answered, denied or redirected.', { type: 'string', enum: ['waiting', 'late', 'replied'] }),
        query('authority', 'Key of the organism, from `authorities`.', { type: 'string' }),
      ],
      responses: {
        200: ok('Requests.', object({
          requests: rows({
            authorityName: text(), channel: choice(['email', 'saip', 'quesabes'], 'How the request went out.'), status: choice(['sent', 'expired', 'overdue', 'answered', 'denied', 'redirected']),
            sentAt: instant(), dueAt: maybeText('Last day of the term, `YYYY-MM-DD`.'), extended: flag('The organism extended the term.'), repliedAt: maybeInstant('When the site recorded the answer.'),
            externalUrl: maybeText('Public page of the request, if the channel has one.'), noteId: maybeText('Id for `/api/info-requests/notes/{id}`.'),
            purchases: rows({ compraId: text(), releaseId: text('Id for `/api/contracts/{id}`.'), organism: text(), items: list(text()), causes: list(text(), 'What the organism answered about the price. The quote is in the purchase.') }),
          }),
          pagination: totalPages,
          totals: object({ requests: integer(), purchases: integer(), waiting: integer(), late: integer(), replied: integer() }, 'Over every request sent, without the filters.'),
          authorities: rows({ key: text(), name: text(), requests: integer() }),
        })),
      },
    },
  },
  '/api/info-requests/notes': {
    get: {
      tags: ['Investigations'],
      operationId: 'listInformationRequestNotes',
      summary: 'Information requests without an answer',
      description: 'The site asks organisms for the documents of purchases with unusual prices, under the access-to-information law (18.381). When the legal term ends with no answer, it publishes a note. At most 100, newest first. `data` is an **array**, empty when no request is overdue. For the format, read the invented example at `/api/info-requests/notes/ejemplo`.',
      responses: { 200: ok('Notes.', { type: 'array', items: { $ref: '#/components/schemas/InformationRequestNote' } }) },
    },
  },
  '/api/info-requests/notes/{id}': {
    get: {
      tags: ['Investigations'],
      operationId: 'getInformationRequestNote',
      summary: 'One information request without an answer',
      description: 'One note. The id `ejemplo` returns an **invented** note with `example: true`: do not quote it.',
      parameters: [path('id', 'Note id, 24 hexadecimal characters, or `ejemplo`.', 'ejemplo')],
      responses: { 200: ok('The note.', { $ref: '#/components/schemas/InformationRequestNote' }), 404: failure('The note does not exist or was withdrawn.') },
    },
  },

  // ---- Boletines y medios ----
  '/api/blog': {
    get: {
      tags: ['Media'],
      operationId: 'listNewsletterIssues',
      summary: 'Weekly and daily newsletters',
      description: 'Published issues, newest first. The weekly issue covers Monday to Sunday and an AI model writes its analysis. The daily issue gathers the notes of the day and the purchases of the day before. The text is in Spanish.',
      parameters: [pageParam(), limitParam(12, 24), query('kind', 'Default: both.', { type: 'string', enum: ['weekly', 'daily'] })],
      responses: {
        200: ok('A page of issues.', object({
          items: rows({
            slug: text(), kind: choice(['weekly', 'daily']), title: text(), excerpt: text(), periodStart: instant(), periodEnd: instant(), publishedAt: instant(), eligibleExpenseCount: integer('Awards in the period.'), totalAmountUyu: number(),
            weekKey: text('Weekly only. Monday of the week.'), anomalySummary: object({ total: integer(), highCritical: integer(), unexplained: integer(), dataErrors: integer(), pendingAiReview: integer(), bySeverity: object({ low: integer(), medium: integer(), high: integer(), critical: integer() }) }, 'Weekly only.'),
            dayKey: text('Daily only.'), expensesDay: text('Daily only. Day of the purchases.'), notes: rows({ slug: text(), title: text(), dek: text(), lane: text(), subjectLabel: text(), amountUyu: maybeNumber(), measured: text() }, 'Daily only.'), noteCount: integer('Daily only.'), newAnomalies: integer('Daily only.'), withdrawnNotes: integer('Daily only.'),
          }),
          pagination: pages,
        })),
      },
    },
  },
  '/api/blog/{slug}': {
    get: {
      tags: ['Media'],
      operationId: 'getNewsletterIssue',
      summary: 'One newsletter issue',
      description: 'The full issue. A weekly slug is `resumen-semanal-YYYY-MM-DD`, with the Monday of the week. A daily slug is `diario-YYYY-MM-DD`.',
      parameters: [path('slug', 'Slug from `/api/blog`.', 'resumen-semanal-2026-12-14')],
      responses: {
        200: ok('The issue.', object({
          slug: text(), kind: choice(['weekly', 'daily']), title: text(), excerpt: text(), periodStart: instant(), periodEnd: instant(), publishedAt: instant(), eligibleExpenseCount: integer(), totalAmountUyu: number(),
          topExpenses: rows({ rank: integer(), releaseId: text(), ocid: text(), title: text(), buyerName: text(), supplierNames: list(text()), amountUyu: number() }, 'Largest purchases of the period.'),
          analysis: object({ headline: text(), overview: list(text()), spendingPatterns: list(text()), cautions: list(text()) }, 'Weekly only.'), anomalySummary: object({}, 'Weekly only.'),
          anomalyFindings: rows({ anomalyId: text(), releaseId: text(), type: text(), severity: text(), description: text(), buyerName: text(), supplierName: text(), itemDescription: text(), detectedValue: number(), expectedMin: number(), expectedMax: number(), currency: text(), zScore: number(), aiExplainable: maybeText(), aiCategory: maybeText() }, 'Weekly only.'),
          topicHighlights: list({}, 'Weekly only.'), methodology: object({}, 'Weekly only.'), dayKey: text('Daily only.'), expensesDay: text('Daily only.'), notes: list({ type: 'object' }, 'Daily only.'), newAnomalies: integer('Daily only.'), withdrawnNotes: integer('Daily only.'),
        })),
        404: failure('The issue does not exist.'),
      },
    },
  },
  '/api/pauta': {
    get: {
      tags: ['Media', 'Analytics'],
      operationId: 'getStateAdvertising',
      summary: 'State spending on advertising',
      description: 'Purchases of the catalogue class "advertising and publicity": who sells it, who buys it and in which format. State companies that publish few of their purchases are under-represented. The totals are exact. The rankings merge the main actors of each catalogue code, so a small actor can miss some amount.',
      responses: {
        200: ok('Advertising.', object({
          total: number('UYU.'), formatCount: integer(), topOutlet: nullable(object({ name: text(), value: number() })),
          outlets: rows({ name: text(), value: number('UYU.'), category: maybeText('Kind of supplier.'), share: number('0 to 1.') }, 'Top 15 sellers.'), buyers: rows({ id: text(), name: text(), value: number('UYU.'), count: integer() }, 'Top 12.'),
          formats: rows({ name: text(), value: number('UYU.'), contracts: integer(), share: number('0 to 1.') }, 'Top 12.'), byYear: rows({ year: integer(), value: number('UYU.') }), meta: object({ classNames: list(text()), basis: text(), totalsExact: flag(), rankingsBasis: text() }),
        })),
      },
    },
  },
  '/api/canales-youtube': {
    get: {
      tags: ['Media'],
      operationId: 'listChannelVideos',
      summary: 'Latest videos of Uruguayan public-affairs channels',
      description: 'Last videos of a directory of verified channels: State bodies, media, parties and analysts. At most 6 per channel and 140 in total, newest first, refreshed every hour from YouTube. `failed` lists the channels that YouTube did not serve.',
      parameters: [query('channel', 'YouTube channel id of the directory, from `/api/canales-youtube/stats`. **An unknown id is ignored and the answer holds every channel.**', { type: 'string' }, 'UCz1Li9JcQB9XP-HfgN0IYLQ')],
      responses: {
        200: ok('Videos.', object({
          videos: rows({ videoId: text(), title: text(), published: instant(), channelId: text(), channelName: text(), category: choice(['estado', 'medios', 'partidos', 'analisis']), url: text(), thumbnail: text() }),
          fetchedAt: maybeInstant(), failed: list(text(), 'Channel ids.'),
        }), { stale: flag('YouTube failed and these are the last known videos.') }),
      },
    },
  },
  '/api/canales-youtube/stats': {
    get: {
      tags: ['Media'],
      operationId: 'getChannelStats',
      summary: 'Audience of the YouTube channels',
      description: 'Subscribers, videos and views of each channel of the directory, refreshed at night. `subscribers`, `videos` and `views` are the texts that YouTube shows. Use `subscribersApprox` to sort.',
      responses: {
        200: ok('Figures by channel.', object({
          stats: {
            type: 'object', description: 'Key: channel id. Empty when the figures could not be read.',
            additionalProperties: object({
              channelId: text(), subscribers: maybeText(), subscribersApprox: maybeNumber(), videos: maybeText(), views: maybeText(), country: maybeText(), joined: maybeText(), lastUpload: maybeText('`YYYY-MM-DD`.'), selfDescription: maybeText(),
              sample: object({ n: integer(), topicHits: integer(), mentions: object({}) }, 'Titles of the last videos: how many are about public affairs.'), checkedAt: instant(),
            }),
          },
          checkedAt: maybeInstant(),
        })),
      },
    },
  },
  '/api/convenios-marco': {
    get: {
      tags: ['Licitaciones'],
      operationId: 'listFrameworkAgreements',
      summary: 'Framework agreements and their expiry',
      description: 'Every awarded framework agreement of the Uruguayan State with an expiry date, soonest first, read once a day from its official page. `daysLeft` is negative after the expiry. `calls` are the open calls to join a new agreement. Answers 503 when the data cannot be read.',
      responses: {
        200: ok('Agreements and open calls.', object({
          checkedAt: instant(),
          agreements: rows({
            compraId: text(), number: text(), buyer: text(), object: text('What is bought.'), validUntil: instant('Last day in force.'), daysLeft: integer(), resolvedAt: maybeInstant(),
            extensions: rows({ publishedAt: instant(), url: text() }), participants: integer('Companies that made an offer, not the winners.'), storeUrl: maybeText(), sourceUrl: text(),
          }),
          calls: rows({ compraId: text(), title: text(), buyer: maybeText(), endDate: maybeInstant() }),
        })),
      },
    },
  },
  '/api/comparativa/estado': {
    get: {
      tags: ['Licitaciones'],
      operationId: 'getTenderServicesStatus',
      summary: 'Daily check of the private tender-alert services',
      description: 'Result of the last automatic check of the services compared at `/comparativa`: whether each site answers, whether its published price changed, and services found by the search that nobody has reviewed yet. Answers 503 when the data cannot be read.',
      responses: {
        200: ok('Status.', object({
          checkedAt: maybeInstant(), usdUyu: number('Pesos per dollar, monthly average.'),
          services: {
            type: 'object', description: 'Key: service id.',
            additionalProperties: object({ down: flag('Failed two checks in a row.'), up: flag('Answered in the last check.'), priceChanged: flag(), newPrices: list(text()) }),
          },
          found: rows({ host: text(), url: text(), name: text(), quote: text('Sentence copied from its site.'), price: maybeText(), since: instant() }),
        })),
      },
    },
  },

  // ---- Prensa ----
  '/api/prensa': {
    get: {
      tags: ['Media'],
      operationId: 'searchPress',
      summary: 'Search headlines of Uruguayan newspapers and of the Presidency',
      description: 'Headlines that 13 Uruguayan outlets and the Presidency published since this archive started, newest first. It returns the headline, the outlet, the date and the link, never the text of the article. **The site did not verify the content.** `/api/prensa/medios` says from when each outlet is read.',
      parameters: [...pressFilters, pageParam(500), limitParam(30, 60)],
      responses: {
        200: ok('A page of headlines.', object({
          items: rows({
            outlet: object({ id: text(), name: text() }), sourceType: choice(PRESS_TYPES, '`oficial` is the State about itself.'), title: text(), url: text('The article, on the site of its outlet.'),
            section: maybeText('Section, as the outlet names it.'), publishedAt: instant('Date given by the outlet. The Presidency gives the day only.'), firstSeenAt: instant('When this site saw it.'), political: flag('The headline or its section is about Uruguayan politics. A word rule decides it.'),
          }),
          pagination: pages, notice: text('Show it next to the headlines.'),
        })),
        400: failure('A filter has a value that does not exist, or `q` has no searchable word.'),
      },
    },
  },
  '/api/prensa/medios': {
    get: {
      tags: ['Media'],
      operationId: 'listPressOutlets',
      summary: 'Outlets in the press archive',
      description: 'Every outlet with its id for the `medio` filter, how many headlines the archive has and when it was last read. An outlet with an old `lastReadAt` is failing: its silence is not a lack of news.',
      responses: { 200: ok('The outlets.', object({ outlets: rows({ id: text(), name: text(), type: choice(PRESS_TYPES), items: integer(), since: maybeInstant('First read.'), lastReadAt: maybeInstant('Last good read.') }) })) },
    },
  },

  // ---- Seguimientos ----
  '/api/seguimientos': {
    get: {
      tags: ['Media'],
      operationId: 'listTrackings',
      summary: 'Political topics the site follows',
      description: 'Topics with a public timeline, the one with the latest event first. A person writes the `curado` ones. A program opens the `automatico` ones from an official text and headlines of three different outlets.',
      parameters: [pageParam(500), limitParam(20, 60), forAiParam],
      responses: {
        200: ok('A page of topics.', object({
          items: rows({ ...trackingHead, lastEvent: nullable(object(trackingEvent)), eventCount: integer(), outletCount: integer('Outlets quoted in the timeline.') }),
          pagination: pages,
        })),
      },
    },
  },
  '/api/seguimientos/{slug}': {
    get: {
      tags: ['Media'],
      operationId: 'getTracking',
      summary: 'One political topic with its timeline',
      description: 'The question, the short answer, literal quotes of the law, the dated timeline and what is still unknown. **A `prensa` event is a headline: attribute it to its outlet.** A `votacion` event comes from automatic captions: check the video.',
      parameters: [path('slug', 'Slug of the topic. `/api/seguimientos` lists them.', 'ley-de-competitividad'), forAiParam],
      responses: {
        200: ok('The topic.', object({
          ...trackingHead, outletCount: integer('Outlets quoted in the timeline.'),
          quotes: rows({ cite: text(), text: text('Literal text, in Spanish.'), note: nullable(twoLanguages), source: trackingSource }),
          events: rows(trackingEvent, 'Newest first.'),
          unknowns: { type: 'array', items: twoLanguages, description: 'What is not known yet. Say it when you answer about the topic.' },
          corrections: rows({ date: instant(), text: twoLanguages }),
        })),
        404: failure('The topic does not exist, or it was withdrawn.'),
      },
    },
  },

  // ---- Parlamento ----
  '/api/parlamento': {
    get: {
      tags: ['Parliament'],
      operationId: 'listParliamentSessions',
      summary: 'Sessions of Parliament, summarised',
      description: 'Plenary sessions published on YouTube, newest first, with a plain-language summary. An AI model writes it from the automatic captions. **It is not a verified quote**: check the video at second `t` before you attribute words.',
      parameters: [query('chamber', 'Default: every chamber.', { type: 'string', enum: CHAMBERS }), pageParam(10000), limitParam(30, 60)],
      responses: {
        200: ok('A page of sessions.', object({
          sessions: rows({
            videoId: text(), chamber: choice(CHAMBERS), videoTitle: text(), sessionDate: instant(), durationSeconds: integer(), headline: text(), summary: text(),
            topics: rows({ title: text(), t: integer('Second of the video.'), outcome: TOPIC_OUTCOME }, 'First 3 topics.'), topicCount: integer(), voteCount: integer(), transcriptWords: integer(), summarizedAt: instant(),
          }),
          byChamber: { type: 'object', description: 'Sessions by chamber.', additionalProperties: { type: 'integer' } }, total: integer('All the sessions, without the filter.'), totalSeconds: integer('All the sessions, without the filter.'), pagination: pages,
        })),
      },
    },
  },
  '/api/parlamento/{videoId}': {
    get: {
      tags: ['Parliament'],
      operationId: 'getParliamentSession',
      summary: 'One session: topics, votes and figures',
      description: 'Every topic of the session with its explanation, votes and figures, and the time in the video. It comes from automatic captions: a vote count can be misheard.',
      parameters: [videoId],
      responses: {
        200: ok('The session and its neighbours in the same chamber.', object({
          session: object({
            videoId: text(), chamber: choice(CHAMBERS), videoTitle: text(), sessionDate: instant(), publishedAt: instant(), durationSeconds: integer(), headline: text(), summary: text(),
            topics: rows({ title: text(), explanation: text(), whyItMatters: maybeText(), t: integer('Second of the video.'), outcome: TOPIC_OUTCOME, votes: rows(vote), figures: rows({ value: text(), sentence: text(), t: integer() }) }),
            votes: rows(vote, 'Every vote, also the procedural ones.'), glossary: rows({ term: text(), meaning: text() }), transcriptWords: integer(), model: text('AI model.'), summarizedAt: instant(),
          }),
          prev: neighbour, next: neighbour,
        })),
        400: failure('The id is not a YouTube id.'),
        404: failure('The session does not exist.'),
      },
    },
  },
  '/api/parlamento/{videoId}/transcripcion': {
    get: {
      tags: ['Parliament'],
      operationId: 'getParliamentTranscript',
      summary: 'Captions of one session',
      description: 'The automatic captions of the session, with the second of each segment. A whole session can weigh 500 KB: send `q` to get only the passages about a matter. The captions have errors in names and figures, so link the second of the video when you quote them.',
      parameters: [
        videoId,
        query('q', 'Words to look for. Every word must be in the same passage. Case and accents do not matter. Capped at 120 characters.', { type: 'string', maxLength: 120 }, 'salud mental'),
      ],
      responses: {
        200: ok('Without `q`: `segments`. With `q`: `q`, `total` and `passages`.', object({
          videoId: text(), chamber: choice(CHAMBERS), videoTitle: text(), sessionDate: instant(), segments: rows({ t: number('Second of the video.'), txt: text() }, 'Only without `q`. The whole session.'),
          q: text('Only with `q`.'), total: integer('Only with `q`. Matching passages.'), passages: rows({ t: number('Second where the passage starts.'), text: text(), videoUrl: text('Video at that second.') }, 'Only with `q`. The first 20.'),
        })),
        400: failure('The id is not a YouTube id.'),
        404: failure('The session does not exist or has no captions.'),
      },
    },
  },
}

/** Los esquemas que más de una lectura comparte por `$ref`. */
export const readSchemas = {
  InformationRequestNote: object({
    id: text(), path: text('Page of the note.'), authorityName: text(), status: choice(['overdue', 'answered', 'denied', 'redirected'], 'It can change after publication.'), sentAt: instant(), dueAt: text('End of the legal term, `YYYY-MM-DD`.'), noteAt: instant(),
    press: flag('No answer, and the mailbox was read recently.'), example: flag('Present and true only in the invented example.'),
    note: object({
      title: text(), update: maybeText('What changed after publication.'), lead: text(), purchases: rows({ compraId: text(), releaseId: text(), heading: text(), facts: list(text()), officialUrl: text() }),
      asked: list(text(), 'Documents requested.'), law: rows({ cite: text(), quote: text() }), limits: list(text(), 'What the note does not say.'),
    }),
  }),
}
