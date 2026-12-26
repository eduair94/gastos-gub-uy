/**
 * El plan de una búsqueda de texto sobre `releases` (2,2 M de documentos).
 *
 * El 24-12-2026 `/api/contracts?search=servicio` daba 500 a los 8 s, igual que «la paz» o
 * «servicio de limpieza». El índice de texto acotaba con la PRIMERA palabra de la frase. Una
 * palabra que está en medio millón de compras no acota nada: Mongo junta todas las coincidencias
 * antes de ordenar.
 *
 * Hay dos planes y cada uno es rápido donde el otro es lento. Medido en producción:
 *
 *   palabra rara    índice de texto «paz» (1.611 compras)          63 ms
 *   palabra común   índice de texto «servicio»                     corte a los 6 s
 *   palabra común   recorrer el índice de fecha con la regex       4 ms
 *
 * Por eso se cuenta cada palabra con un tope bajo y se elige. El conteo con tope cuesta ~240 ms
 * en el peor caso, porque se detiene al llegar al tope.
 */

import { significantWords } from '../../../shared/utils/text'
import { rutFromSearchBox, safeRegex, supplierIdsForRut } from './query'

/** Una palabra con más compras que este tope no sirve para acotar. */
export const COMMON_WORD_LIMIT = 10_000

/** Cuántas palabras se cuentan. Las más largas primero: suelen ser las más raras. */
const MAX_PROBED_WORDS = 4

/**
 * `text`: el índice de texto acota con `word`.
 * `walk`: todas las palabras son comunes, se recorre el índice del orden pedido.
 * `none`: la frase no tiene letras ni números, no puede coincidir con nada.
 */
export type SearchPlan =
  | { kind: 'text', word: string }
  | { kind: 'walk', word: string }
  | { kind: 'none' }

/** Las palabras de la frase, sin signos ni repetidas, de la más larga a la más corta. */
export function searchWords(phrase: string): string[] {
  const words = phrase.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
  return [...new Set(words)].sort((a, b) => b.length - a.length)
}

/**
 * El ocid de un número de compra pegado desde el sitio oficial. Acepta `1397824`, `i509571`, el id
 * de una publicación (`adjudicacion-1397824`), el ocid entero y el enlace de la ficha oficial. El
 * índice de texto no cubre el ocid: buscar el número devolvía 0 compras.
 */
export function purchaseOcid(phrase: string): string | null {
  const id = /^(?:ocds-[a-z0-9]+-|[a-z_]+-|https?:\/\/\S+\/id\/)?([ai]?\d{5,8})\/?$/i.exec(phrase)?.[1]
  return id ? `ocds-yfs5dr-${id.toLowerCase()}` : null
}

/**
 * El filtro exacto de una frase que es un identificador: un número de compra o el RUT de un
 * proveedor. Los dos campos tienen índice. Cualquier otra frase devuelve null.
 */
export function identifierClause(phrase: string): Record<string, unknown> | null {
  const ocid = purchaseOcid(phrase)
  if (ocid) return { ocid }
  const rut = rutFromSearchBox(phrase)
  return rut ? { 'awards.suppliers.id': { $in: supplierIdsForRut(rut) } } : null
}

/**
 * Elige el plan. `countWord` cuenta las compras que tienen la palabra, hasta
 * `COMMON_WORD_LIMIT + 1`. Devuelve null cuando no llegó a contar: se toma como común.
 */
export async function planSearch(
  phrase: string,
  countWord: (word: string) => Promise<number | null>,
): Promise<SearchPlan> {
  const words = searchWords(phrase)
  if (!words.length) return { kind: 'none' }

  const probed = await Promise.all(words.slice(0, MAX_PROBED_WORDS).map(async word => ({
    word,
    count: await countWord(word) ?? Number.POSITIVE_INFINITY,
  })))
  const rarest = (list: typeof probed) => list.reduce((a, b) => (b.count < a.count ? b : a))

  // Una palabra sin ninguna compra puede ser una a medio escribir («paz limpi»). Acota mejor otra
  // que sí exista y sea rara: la regex revisa después la frase entera, fragmento incluido.
  const found = probed.filter(p => p.count > 0)
  const best = found.length ? rarest(found) : null
  if (best && best.count <= COMMON_WORD_LIMIT) return { kind: 'text', word: best.word }

  // Recorrer sirve cuando la frase seguro aparece pronto. Con una palabra que no existe, el
  // recorrido llegaría al final de la colección para contestar que no hay nada.
  const missing = probed.find(p => p.count === 0)
  if (missing) return { kind: 'text', word: missing.word }
  return { kind: 'walk', word: best!.word }
}

const SEARCH_FIELDS = [
  'tender.title', 'tender.description', 'awards.items.description', 'awards.items.title',
  'awards.items.classification.description', 'buyer.name', 'awards.suppliers.name',
] as const

type SearchField = typeof SEARCH_FIELDS[number]

const anyField = (text: string, skip: readonly SearchField[] = []) =>
  SEARCH_FIELDS.filter(field => !skip.includes(field)).map(field => ({ [field]: safeRegex(text) }))

/**
 * La frase tal cual en algún campo, o el número de compra o RUT que alguien copia del sitio oficial.
 *
 * `chosen` son los nombres que otro filtro ya eligió. Una palabra suelta no se busca ahí: está en todas
 * las compras de esa oficina y no filtra nada. «policial» dentro de Sanidad Policial devolvía 837
 * compras de salud en una ficha sobre chalecos antibala.
 */
export function phraseClause(phrase: string, chosen: readonly SearchField[] = []): Record<string, unknown> {
  const identifier = identifierClause(phrase)
  return { $or: [...anyField(phrase, searchWords(phrase).length === 1 ? chosen : []), ...(identifier ? [identifier] : [])] }
}

/** Cuántas palabras se exigen como máximo: cada una es una regex más por compra. */
const MAX_REQUIRED_WORDS = 12

/**
 * Todas las palabras de la frase, cada una en cualquier campo. Con una sola palabra que cuente
 * devuelve null: relajar no aporta.
 */
export function everyWordClause(phrase: string): Record<string, unknown> | null {
  const words = significantWords(phrase).slice(0, MAX_REQUIRED_WORDS)
  return words.length > 1 ? { $and: words.map(word => ({ $or: anyField(word) })) } : null
}

/** El filtro `$text` de una palabra. Mongo lo exige en la primera etapa `$match`. */
export function wordClause(word: string): Record<string, unknown> {
  return { $text: { $search: word, $caseSensitive: false, $diacriticSensitive: false } }
}
