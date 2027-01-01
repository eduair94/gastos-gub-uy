/**
 * Shared query primitives for the public API.
 *
 * Everything here is reachable by anonymous callers, so treat every
 * input as hostile.
 */
import { createError } from 'h3'
import { bodiesNamedBy } from '../../../shared/organism-body'
import { parseQueryList, rawQueryListValues } from '../../../shared/utils/query-list'
import { supplierIdsForRut } from '../../../shared/utils/supplier-id'

/**
 * Escapes a user string for safe use inside a RegExp.
 *
 * Without this, a query like `(a+)+$` reaches the regex engine and
 * becomes a ReDoS against an unauthenticated endpoint backed by a
 * 2.1M-document collection.
 */
export function escapeRegex(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Las comillas que envuelven la frase entera. */
const QUOTED = /^["'“‘«]([^"“”«»]+)["'”’»]$/u

/** El texto en una sola línea, sin caracteres de control. */
const plainSpaces = (raw: string) => raw.replace(/\p{Cc}/gu, ' ').replace(/\s+/g, ' ').trim()

/** Caps a user-supplied search string so a pathological input can't
 *  build an enormous regex or text query. Control characters go too: a NUL
 *  inside a regex makes Mongo reject the whole query. Las comillas que envuelven toda la frase
 *  también: la búsqueda ya es literal, y `"tomografo"` daba 0 de 325 compras. */
export function sanitizeSearch(raw: unknown, maxLen = 120): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = plainSpaces(raw).replace(QUOTED, '$1').trim()
  if (!trimmed) return null
  // Por carácter y no por unidad UTF-16: un emoji partido al medio rompe `encodeURIComponent`.
  return Array.from(trimmed).slice(0, maxLen).join('')
}

/** Si las comillas envuelven la frase: pide ese texto y nada más. */
export function isQuoted(raw: unknown): boolean {
  return typeof raw === 'string' && QUOTED.test(plainSpaces(raw))
}

/** Las variantes con tilde de cada letra que en español (y portugués) se escribe de más de una forma. */
const ACCENT_VARIANTS: Record<string, string> = {
  a: 'aáàäâã', e: 'eéèëê', i: 'iíìïî', o: 'oóòöôõ', u: 'uúùüû', n: 'nñ', c: 'cç',
}

/**
 * El patrón de un texto literal que ignora las tildes, ya escapado.
 *
 * La opción `i` de Mongo ignora mayúsculas pero no tildes: «administracion nacional» devolvía
 * 0 organismos y «administración nacional» 4. La gente busca sin tildes y el registro mezcla
 * las dos formas, así que cada letra acepta todas sus variantes, en los dos sentidos.
 */
export function searchPattern(raw: string): string {
  return Array.from(raw.normalize('NFC'), (ch) => {
    const base = ch.normalize('NFD').charAt(0).toLowerCase()
    const variants = ACCENT_VARIANTS[base]
    return variants ? `[${variants}${variants.toUpperCase()}]` : escapeRegex(ch)
  }).join('')
}

/** Builds a case- and accent-insensitive, unanchored regex from user input. */
export function safeRegex(raw: string, flags = 'i'): RegExp {
  return new RegExp(searchPattern(raw), flags)
}

/**
 * El patrón de un nombre que tiene todas las palabras, en cualquier orden.
 *
 * Con la frase corrida, «juan perez» daba 0 proveedores y «perez juan» 7; «intendencia rocha»
 * daba 0 organismos porque el nombre dice «Intendencia de Rocha».
 */
export function wordsPattern(raw: string): string {
  const words = raw.split(/\s+/).filter(Boolean).slice(0, 8)
  return words.length > 1
    ? `^${words.map(word => `(?=[\\s\\S]*${searchPattern(word)})`).join('')}`
    : searchPattern(raw)
}

/** `wordsPattern` como regex, sin mirar mayúsculas. */
export function wordsRegex(raw: string): RegExp {
  return new RegExp(wordsPattern(raw), 'i')
}

/**
 * Lee un RUT escrito a mano: con o sin `R`, barra, puntos, guiones o espacios.
 * Devuelve sus 12 dígitos. Cualquier otro texto devuelve null.
 */
export function rutFromSearch(raw: string): string | null {
  const m = /^\s*r?\s*\/?\s*([\d.\-\s]+)$/i.exec(raw)
  if (!m) return null
  const digits = m[1]!.replace(/\D/g, '')
  return digits.length === 12 ? digits : null
}

const RUT_WEIGHTS = [4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]

/** El último dígito de un RUT sale de los otros once. Medido el 26-12-2026: lo cumplen 35.120 de 35.207. */
const hasRutCheckDigit = (rut: string): boolean =>
  (11 - RUT_WEIGHTS.reduce((sum, weight, i) => sum + weight * Number(rut[i]), 0) % 11) % 11 === Number(rut[11])

/**
 * El RUT de un cuadro de búsqueda. Repone el cero inicial, que una planilla borra: el 13 % de los
 * proveedores tiene un RUT que empieza con cero.
 *
 * WARNING: no la uses para leer un id. El registro tiene ids de 11 dígitos, como `R/08011597019`.
 */
export function rutFromSearchBox(raw: string): string | null {
  const exact = rutFromSearch(raw)
  if (exact) return exact
  const padded = rutFromSearch(raw.replace(/\d/, '0$&'))
  return padded && hasRutCheckDigit(padded) ? padded : null
}

/** Las grafías viven en shared/: también las usan los jobs. */
export { allSupplierSpellings, supplierIdSpellings, supplierIdsForRut } from '../../../shared/utils/supplier-id'

/** Busca las palabras de un texto dentro del nombre. Sin escapar, `(` o `a[` daban 500. */
export function nameSearchFilter(search: unknown): { name: { $regex: string, $options: 'i' } } | null {
  const text = sanitizeSearch(search)
  return text ? { name: { $regex: wordsPattern(text), $options: 'i' } } : null
}

/**
 * El filtro de una búsqueda de organismos: por su nombre, su ministerio o su sigla. «ANTEL» y
 * «Ministerio de Salud Pública» no están en el nombre de ningún comprador. Ver shared/organism-body.ts.
 */
export function organismSearchFilter(
  search: unknown, fields: { id: string, name: string } = { id: 'buyerId', name: 'name' },
): Record<string, unknown> | null {
  const text = sanitizeSearch(search)
  if (!text) return null
  const byName = (words: string) => ({ [fields.name]: { $regex: wordsPattern(words), $options: 'i' } })
  const byBody = bodiesNamedBy(text)
    .map(({ inciso, rest }) => ({ [fields.id]: { $regex: `^${inciso}-` }, ...(rest ? byName(rest) : {}) }))
  return byBody.length ? { $or: [byName(text), ...byBody] } : byName(text)
}

/**
 * El filtro de una búsqueda de proveedores. Un RUT busca por `supplierId`, porque
 * el nombre nunca contiene el RUT. Cualquier otro texto busca en el nombre.
 */
export function supplierSearchFilter(search: unknown): Record<string, unknown> | null {
  const text = sanitizeSearch(search)
  const rut = text ? rutFromSearchBox(text) : null
  return rut ? { supplierId: { $in: supplierIdsForRut(rut) } } : nameSearchFilter(text)
}

/**
 * Elige la ficha principal cuando un RUT tiene más de un `supplierId`: la que
 * tiene más contratos. Con el mismo conteo gana el orden de `supplierIdsForRut`.
 */
export function mainSupplierRecord<T extends { supplierId: string, totalContracts?: number }>(records: T[], rut: string): T | null {
  const order = supplierIdsForRut(rut)
  const ranked = records
    .filter(r => order.includes(r.supplierId))
    .sort((a, b) => (b.totalContracts ?? 0) - (a.totalContracts ?? 0)
      || order.indexOf(a.supplierId) - order.indexOf(b.supplierId))
  return ranked[0] ?? null
}

export function toInt(v: unknown, fallback: number, min: number, max: number): number {
  const n = v === '' ? Number.NaN : Number(v)
  if (!Number.isFinite(n)) return fallback
  return Math.min(Math.max(Math.trunc(n), min), max)
}

/**
 * El valor de `map` para una clave que llega en la URL. Sólo cuentan las claves propias: con
 * `map[key]`, `?sortBy=constructor` devolvía una función y Mongo ordenaba 2,2 millones de filas por
 * un campo inexistente (11 s).
 */
export function ownValue<T>(map: Record<string, T>, key: unknown): T | undefined {
  return typeof key === 'string' && Object.hasOwn(map, key) ? map[key] : undefined
}

/**
 * Un filtro numérico de la URL. Ausente o vacío es `null`: no filtra.
 *
 * Un valor que no es un número contesta 400. Hasta el 28-12-2026 se ignoraba, y
 * `/api/contracts/stats?year=abc` devolvía el total de todo el corpus como si fuera el del filtro.
 */
export function numberParam(query: Record<string, unknown>, name: string): number | null {
  const v = query[name]
  if (v === undefined || v === null || String(v).trim() === '') return null
  const n = Array.isArray(v) ? Number.NaN : Number(v)
  if (Number.isFinite(n)) return n
  throw createError({ statusCode: 400, statusMessage: `Invalid ${name}: it must be one number` })
}

/**
 * Un filtro con valores fijos. Ausente o vacío es `null`. Otro valor contesta 400, por lo mismo que `numberParam`:
 * hasta el 01-01-2027 `/api/analytics/anomalies?ai=zzz` devolvía las 7.324 alertas como si fueran las del filtro.
 */
export function choiceParam<T extends string>(query: Record<string, unknown>, name: string, choices: readonly T[]): T | null {
  const v = query[name]
  if (v === undefined || v === null || v === '') return null
  const choice = choices.find(c => c === v)
  if (choice) return choice
  throw createError({ statusCode: 400, statusMessage: `Invalid ${name}: it must be one of ${choices.join(', ')}` })
}

/** Un filtro de sí o no. Las fichas de casos lo pasan como booleano. */
export function flagParam(query: Record<string, unknown>, name: string): boolean {
  const v = query[name]
  if (typeof v === 'boolean') return v
  const choice = choiceParam(query, name, ['true', '1', 'false', '0'])
  return choice === 'true' || choice === '1'
}

/**
 * Normalises a query param that may arrive as a scalar or a repeated key.
 *
 * Values are comma-separated, and a value may itself contain a comma, so the
 * separator is escaped inside each value — see shared/utils/query-list.ts.
 */
export function toArray(v: unknown): string[] {
  return parseQueryList(v, true)
}

/**
 * Exact-match candidates for a filter on a NAME (buyer, supplier, article
 * description) — the fields whose real values contain commas.
 *
 * Alongside the split values it offers the unsplit param as one more candidate,
 * so links shared before the separator was escaped
 * (`?buyers=Administración Nacional de Combustible, Alcohol y Portland`) still
 * match the buyer they name instead of two fragments that exist nowhere. The
 * extra candidate rides in the same indexed `$in`, and matches nothing when the
 * comma really was a separator.
 */
export function toNameCandidates(v: unknown): string[] {
  const values = toArray(v)
  const seen = new Set(values)
  for (const raw of rawQueryListValues(v)) {
    if (!seen.has(raw)) {
      seen.add(raw)
      values.push(raw)
    }
  }
  return values
}

/**
 * The public page for a purchase on the government site — the thing a
 * reader can actually open and check against.
 *
 * Derived from `ocid`, NOT `id`. The ocid suffix is the `id_compra` the
 * government's own site keys on, which `rssTitle` confirms
 * (`id_compra:1356289` ↔ `ocds-yfs5dr-1356289`). `id` is a per-release
 * key that does NOT match it on adjustment/cancellation records, and
 * using it silently links to a different contract:
 *
 *   ajuste_llamado-47064  (ocid ocds-yfs5dr-1356289)
 *     /id/1356289 -> Compra Directa 1240/2026   <- correct
 *     /id/47064   -> Compra Directa 1023/2005   <- a real, unrelated contract
 *
 * On a site whose whole claim is "go check the source", pointing at the
 * wrong source is the worst bug available. Verified against the live
 * site for numeric (1355780), legacy alpha (a100) and i-prefixed
 * (i455643) ocids — all resolve.
 *
 * @example sourceUrl('ocds-yfs5dr-1352393')
 *   -> 'https://www.comprasestatales.gub.uy/consultas/detalle/mostrar-llamado/1/id/1352393'
 */
export function sourceUrl(ocid?: string | null): string | null {
  const compraId = compraIdFromOcid(ocid)
  if (!compraId) return null
  return `https://www.comprasestatales.gub.uy/consultas/detalle/mostrar-llamado/1/id/${encodeURIComponent(compraId)}`
}

/** The government's `id_compra`: the ocid with its `ocds-<prefix>-` stripped. */
export function compraIdFromOcid(ocid?: string | null): string | null {
  if (!ocid || typeof ocid !== 'string') return null
  const m = /^ocds-[a-z0-9]+-(.+)$/i.exec(ocid.trim())
  const id = (m?.[1] ?? '').trim()
  return id || null
}

/**
 * The government's **award-detail** page, distinct from the tender/call
 * page `sourceUrl` returns.
 *
 *   sourceUrl   -> /consultas/detalle/mostrar-llamado/1/id/{id}  (the llamado)
 *   awardUrl    -> /consultas/detalle/id/{id}                    (the adjudicación)
 *
 * Both key on the same `id_compra` (ocid suffix). Verified live: id
 * 1207973 resolves to "Compra Directa 21480/2024".
 */
export function awardUrl(ocid?: string | null): string | null {
  const compraId = compraIdFromOcid(ocid)
  if (!compraId) return null
  return `https://www.comprasestatales.gub.uy/consultas/detalle/id/${encodeURIComponent(compraId)}`
}

/**
 * The raw OCDS JSON for a release, keyed by `id` (not ocid) because this
 * endpoint is per-release. Useful to link alongside the human page.
 */
export function ocdsJsonUrl(releaseId?: string | null): string | null {
  if (!releaseId || typeof releaseId !== 'string') return null
  return `https://www.comprasestatales.gub.uy/ocds/release/${encodeURIComponent(releaseId)}`
}
