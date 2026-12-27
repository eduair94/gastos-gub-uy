/**
 * Lo que se dibuja debajo de una respuesta. Sale del JSON que devolvieron las herramientas, nunca de lo
 * que escribió el modelo: un monto de una tarjeta siempre es el del registro.
 */
export interface ResultCard {
  /** Camino dentro del sitio. */
  url: string
  title: string
  detail?: string
  /** Pesos uruguayos. */
  amount?: number
  /** `AAAA-MM-DD`, o un período. */
  date?: string
}

export interface YearPoint { year: number, value: number }

export type ChatBlock
  = | { kind: 'cards', cards: ResultCard[] }
  /** `real`: sin la inflación. */
    | { kind: 'series', points: YearPoint[], real?: boolean, url?: string }

export interface ToolOutput { name: string, text: string }

type Json = Record<string, unknown>
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value)
const words = (value: unknown) => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : ''
const nameOf = (value: unknown) => isObject(value) ? words(value.name) : words(value)
const cut = (text: string, max: number) => text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text

function amountOf(item: Json): number | undefined {
  const amount = isObject(item.amount) ? item.amount.primaryAmount : undefined
  const value = [amount, item.amountUyu, item.totalUyu, item.totalUYU, item.totalValue, item.totalSpending, item.total].find(one => typeof one === 'number' && one > 0)
  return value as number | undefined
}

function dateOf(item: Json): string | undefined {
  const raw = [item.sessionDate, item.publishDate, item.date, item.dayKey].map(words).find(Boolean)
  if (raw) return /^\d{4}-\d{2}-\d{2}/.exec(raw)?.[0]
  return words(item.period) || undefined
}

/** Lo comprado en un contrato. Dice más que «Compra Directa 12/2024», y sin esto el título era el proveedor. */
function boughtIn(item: Json): string {
  const rows = (Array.isArray(item.awards) ? item.awards : []).filter(isObject).flatMap(award => Array.isArray(award.items) ? award.items.filter(isObject) : [])
  return [...new Set(rows.map(row => words(row.description) || (isObject(row.classification) ? words(row.classification.description) : '')).filter(Boolean))].slice(0, 3).join(', ')
}

/** El registro como tarjeta, o nada si no tiene página en el sitio. */
function cardOf(item: Json, site: string): ResultCard | undefined {
  const link = words(item.pageUrl)
  if (!link.startsWith(`${site}/`)) return undefined
  const es = isObject(item.es) ? item.es : {}
  const tender = isObject(item.tender) ? item.tender : {}
  const about = isObject(item.metadata) ? item.metadata : {}
  const buyer = nameOf(item.buyer) || words(item.buyerName) || words(about.buyerName)
  const suppliers = Array.isArray(item.suppliers) ? item.suppliers.map(nameOf).filter(Boolean).join(', ') : ''
  const supplier = suppliers || nameOf(item.supplier) || words(item.supplierName) || words(about.supplierName)
  const title = [
    es.title, item.headline, item.subject, about.itemDescription, boughtIn(item), tender.title, item.title, item.canonicalName, item.name,
    item.razonSocial, item.displayName, supplier, buyer, item.description, item.videoTitle,
  ].map(words).find(Boolean)
  if (!title) return undefined
  const detail = [buyer, supplier].filter(one => one && one !== title).join(' · ') || words(es.dek) || words(item.dek)
  const amount = amountOf(item)
  const date = dateOf(item)
  return {
    url: link.slice(site.length),
    title: cut(title, 140),
    ...(detail ? { detail: cut(detail, 160) } : {}),
    ...(amount ? { amount } : {}),
    ...(date ? { date } : {}),
  }
}

function collect(value: unknown, site: string, found: Map<string, ResultCard>, depth = 0) {
  if (depth > 6 || found.size >= 400) return
  if (Array.isArray(value)) return value.forEach(item => collect(item, site, found, depth + 1))
  if (!isObject(value)) return
  const card = cardOf(value, site)
  // De dos lecturas del mismo registro queda la que trae más.
  if (card && Object.keys(card).length > Object.keys(found.get(card.url) ?? {}).length) found.set(card.url, card)
  for (const item of Object.values(value)) if (typeof item === 'object') collect(item, site, found, depth + 1)
}

const SERIES_LISTS = ['years', 'byYear', 'yearly', 'spendingByYear', 'series']
const SERIES_VALUES = ['realUyu', 'nominalUyu', 'value', 'totalUyu', 'totalValue', 'totalAmount', 'total']

/** Una suma por año, si la respuesta la trae. El año sin terminar no va: parece una caída. */
function seriesOf(value: unknown): { points: YearPoint[], real: boolean } | undefined {
  if (!isObject(value)) return undefined
  const thisYear = new Date().getFullYear()
  for (const name of SERIES_LISTS) {
    const rows = Array.isArray(value[name]) ? value[name].filter(isObject).filter(row => typeof row.year === 'number' && row.year < thisYear && !row.partial) : []
    const field = SERIES_VALUES.find(one => rows.some(row => typeof row[one] === 'number'))
    if (rows.length < 3 || !field) continue
    const points = rows.filter(row => typeof row[field] === 'number').map(row => ({ year: row.year as number, value: row[field] as number }))
    return { points: points.sort((a, b) => a.year - b.year), real: field === 'realUyu' }
  }
  for (const item of Object.values(value)) {
    const inner = isObject(item) ? seriesOf(item) : undefined
    if (inner) return inner
  }
  return undefined
}

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
export const MAX_CARDS = 6

/**
 * Las tarjetas de una respuesta: los registros que la respuesta nombra, por su enlace o por su título.
 * Una búsqueda trae veinte registros y la respuesta usa tres. Mostrar los otros diecisiete confunde.
 * Con dos sumas por año no va ninguna: el gráfico no dice de quién es.
 */
export function blocksFor(outputs: ToolOutput[], answer: string, site: string, seriesTools: ReadonlySet<string>): ChatBlock[] {
  const found = new Map<string, ResultCard>()
  const series = new Map<string, NonNullable<ReturnType<typeof seriesOf>>>()
  for (const { name, text } of outputs) {
    let value: unknown
    try {
      value = JSON.parse(text)
    }
    catch { continue }
    collect(value, site, found)
    const own = seriesTools.has(name) ? seriesOf(value) : undefined
    if (own) series.set(JSON.stringify(own), own)
  }
  const said = plain(answer)
  const named = [...found.values()].filter(({ url, title }) => {
    const path = plain(url)
    const at = said.indexOf(path)
    // `/buyers/3-3` está adentro de `/buyers/3-33`.
    return (at >= 0 && !/[\w%-]/.test(said[at + path.length] ?? '')) || (title.length >= 8 && said.includes(plain(title)))
  })
  const cards = (named.length ? named : found.size === 1 ? [...found.values()] : []).slice(0, MAX_CARDS)
  return [
    ...(series.size === 1 ? [...series.values()].map(one => ({ kind: 'series' as const, ...one })) : []),
    ...(cards.length ? [{ kind: 'cards' as const, cards }] : []),
  ]
}
