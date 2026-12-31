/**
 * Achica una respuesta de la API hasta que entra en el contexto de un modelo.
 *
 * `/api/analytics/spending-trend` pesa 168 KB. Cortar ese JSON por el medio deja un texto inválido y
 * esconde que falta algo. Acá se recortan primero los textos largos y las listas de adentro, después
 * la lista principal, y cada recorte dice cuántos elementos faltan.
 */

/** Campos internos: ocupan lugar y no contestan nada. */
const NOISE = new Set([
  '__v', 'dataVersion', 'createdAt', 'updatedAt', 'webFetchDate', 'rssLink', 'rssPublishDate', 'rssTitle',
  'sourceFileName', 'currencyCheckedAt', 'thumbnail', 'nameNormalized', 'searchText',
])

const ID_FIELDS = ['id', 'supplierId', 'buyerId', 'compraId', 'slug', 'code', 'videoId', 'tcrId', 'groupKey', 'topicKey']

export const DEFAULT_MAX_CHARS = 24_000
export const MIN_MAX_CHARS = 2_000

type Json = Record<string, unknown>

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value)
const isEmpty = (value: unknown) => value === null || value === undefined || value === ''
  || (Array.isArray(value) && value.length === 0) || (isObject(value) && Object.keys(value).length === 0)

function tidyNumber(value: number): number {
  if (Number.isInteger(value)) return value
  return Math.abs(value) >= 1 ? Math.round(value * 100) / 100 : Number(value.toPrecision(4))
}

/** `/api/casos?…` → `/investigaciones/casos/`: la sección de la página que corresponde a un `slug`. */
const SLUG_PAGES: [RegExp, string][] = [
  [/^\/api\/casos/, '/investigaciones/casos/'],
  [/^\/api\/curros/, '/curros/'],
  [/^\/api\/recopilatorios/, '/recopilatorios/'],
  [/^\/api\/investigaciones\/diario/, '/investigaciones/diario/'],
  [/^\/api\/blog/, '/blog/'],
  [/^\/api\/seguimientos/, '/seguimientos/'],
]

const text = (value: unknown) => (typeof value === 'string' && value ? value : undefined)

/** La página del sitio que muestra ese registro, o `undefined`. */
export function pagePath(item: Json, source = ''): string | undefined {
  const slug = text(item.slug)
  if (slug) {
    const base = SLUG_PAGES.find(([path]) => path.test(source))?.[1]
    if (base) return base + encodeURIComponent(slug)
  }
  const compraId = text(item.compraId)
  if (compraId && (item.tenderPeriod || item.classificationSet)) return `/llamados/${encodeURIComponent(compraId)}`
  const release = text(item.releaseId) ?? (item.ocid && (item.buyer || item.tender || item.awards) ? text(item.id) : undefined)
  if (release) return `/contracts/${encodeURIComponent(release)}`
  if (text(item.videoId) && item.chamber) return `/parlamento/${item.videoId}`
  const supplier = text(item.supplierId) ?? (item.sanctions ? text(item.rut) : undefined)
  if (supplier) return `/suppliers/${encodeURIComponent(/^R?\/?(\d{12})$/.exec(supplier)?.[1] ?? supplier)}`
  const buyer = text(item.buyerId)
  if (buyer) return `/buyers/${encodeURIComponent(buyer)}`
  if (text(item.code) && (item.canonicalName || item.totalUYU !== undefined)) return `/products/${encodeURIComponent(String(item.code))}`
  return undefined
}

interface ShapeOptions {
  maxChars?: number | undefined
  /** El origen del sitio, para armar el enlace de cada registro. */
  site?: string | undefined
  /** La dirección que se leyó. Dice a qué sección pertenece un `slug`. */
  source?: string | undefined
}

/** Saca lo vacío y lo interno, redondea y agrega la página de cada registro. */
function clean(value: unknown, options: ShapeOptions): unknown {
  if (typeof value === 'number') return tidyNumber(value)
  if (value instanceof Date) return value.toISOString()
  if (Array.isArray(value)) return value.map(item => clean(item, options))
  if (!isObject(value)) return value

  const out: Json = {}
  const hasId = ID_FIELDS.some(name => value[name])
  for (const [key, raw] of Object.entries(value)) {
    if (NOISE.has(key) || isEmpty(raw)) continue
    if (key === '_id') {
      // El `_id` de una anomalía es el único que tiene, y es el que pide `get_anomaly`.
      if (!hasId && typeof raw !== 'object') out.id = raw
      continue
    }
    // El sitio guarda el texto en dos idiomas. El modelo traduce solo.
    if ((key === 'en' && 'es' in value) || (key.endsWith('En') && `${key.slice(0, -2)}Es` in value)) continue
    const next = clean(raw, options)
    if (!isEmpty(next)) out[key] = next
  }
  const path = options.site && !out.page ? pagePath(value, options.source) : undefined
  if (path) out.pageUrl = `${options.site}${path}`
  return out
}

interface Limits { list: number, nested: number, chars: number }

/** De menos a más recorte. Primero los textos y las listas de adentro; la lista principal, al final. */
const STEPS: Limits[] = [
  { list: 200, nested: 60, chars: 16_000 },
  { list: 100, nested: 30, chars: 4_000 },
  { list: 60, nested: 15, chars: 1_500 },
  { list: 40, nested: 8, chars: 700 },
  { list: 30, nested: 5, chars: 400 },
  { list: 25, nested: 3, chars: 300 },
  { list: 15, nested: 3, chars: 240 },
  { list: 10, nested: 2, chars: 200 },
  { list: 6, nested: 2, chars: 160 },
  { list: 3, nested: 1, chars: 140 },
  { list: 1, nested: 1, chars: 120 },
]

function trim(value: unknown, limits: Limits, insideList = false): unknown {
  if (typeof value === 'string') {
    return value.length > limits.chars ? `${value.slice(0, limits.chars)}… [${value.length - limits.chars} more characters]` : value
  }
  if (Array.isArray(value)) {
    // Una lista de números o de palabras pesa poco: años, etiquetas.
    const cheap = value.every(item => typeof item !== 'object' && String(item).length < 24) ? 3 : 1
    const max = (insideList ? limits.nested : limits.list) * cheap
    const kept = value.slice(0, max).map(item => trim(item, limits, true))
    if (value.length > max) kept.push(`… ${value.length - max} more of ${value.length} not shown`)
    return kept
  }
  if (!isObject(value)) return value
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, trim(item, limits, insideList)]))
}

/** El JSON que recibe el modelo. Siempre es JSON válido y nunca pasa de `maxChars`. */
export function shapeResult(result: unknown, options: ShapeOptions = {}): string {
  const maxChars = Math.max(MIN_MAX_CHARS, Math.min(options.maxChars ?? DEFAULT_MAX_CHARS, 60_000))
  // `{success, data}` es el sobre de la API. El modelo sólo necesita lo de adentro.
  const body = isObject(result) && 'data' in result && 'success' in result ? result.data : result
  const cleaned = clean(body, options) ?? null
  for (const limits of STEPS) {
    const json = JSON.stringify(trim(cleaned, limits))
    if (json.length <= maxChars) return json
  }
  const keys = isObject(cleaned) ? Object.keys(cleaned) : []
  return JSON.stringify({ error: 'The answer is too large. Ask for one record or add filters.', fields: keys.slice(0, 60) })
}
