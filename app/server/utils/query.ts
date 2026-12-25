/**
 * Shared query primitives for the public API.
 *
 * Everything here is reachable by anonymous callers, so treat every
 * input as hostile.
 */
import { bodiesNamedBy } from '../../../shared/organism-body'
import { parseQueryList, rawQueryListValues } from '../../../shared/utils/query-list'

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

/** Caps a user-supplied search string so a pathological input can't
 *  build an enormous regex or text query. Control characters go too: a NUL
 *  inside a regex makes Mongo reject the whole query. Las comillas que envuelven toda la frase
 *  también: la búsqueda ya es literal, y `"tomografo"` daba 0 de 325 compras. */
export function sanitizeSearch(raw: unknown, maxLen = 120): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.replace(/\p{Cc}/gu, ' ').replace(/\s+/g, ' ').trim()
    .replace(/^["'“‘«]([^"“”«»]+)["'”’»]$/u, '$1').trim()
  if (!trimmed) return null
  // Por carácter y no por unidad UTF-16: un emoji partido al medio rompe `encodeURIComponent`.
  return Array.from(trimmed).slice(0, maxLen).join('')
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

/**
 * Las grafías de `supplierId` para un RUT. El corpus guarda el mismo RUT de
 * cuatro formas: `R/` + dígitos, la misma con un espacio al final, `R` + dígitos
 * y los dígitos solos. Un `$in` sobre el índice de `supplierId` encuentra todas.
 */
export function supplierIdsForRut(rut: string): string[] {
  return [`R/${rut}`, `R/${rut} `, `R${rut}`, rut]
}

/**
 * Las grafías de un `supplierId` ya escrito. El feed cambió `R/…` por `R…` y `X/…` por `X…` en 2025.
 * Una lista curada con una sola grafía deja afuera las adjudicaciones del otro período.
 */
export function supplierIdSpellings(id: string): string[] {
  const rut = rutFromSearch(id)
  if (rut) return supplierIdsForRut(rut)
  const foreign = /^([A-Z])\/?(.+)$/.exec(id.trim())
  return foreign ? [`${foreign[1]}/${foreign[2]}`, `${foreign[1]}${foreign[2]}`] : [id]
}

/** Todas las grafías de una lista de `supplierId`, sin repetir. */
export function allSupplierSpellings(ids: readonly string[]): string[] {
  return [...new Set(ids.flatMap(supplierIdSpellings))]
}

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
  const rut = text ? rutFromSearch(text) : null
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

export function toNumberOrNull(v: unknown): number | null {
  if (v === undefined || v === null || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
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
