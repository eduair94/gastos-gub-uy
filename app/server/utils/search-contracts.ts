/**
 * Búsqueda de contratos para `/api/search`, por pasadas.
 *
 * La primera usa el índice de texto de `releases`, igual que `/api/contracts?search=`: el índice
 * acota los candidatos con la palabra más larga y la regex revisa la frase entera en los campos.
 * Medido en producción el 24-12-2026 con 2,2 M de releases: entre 1 y 14 ms.
 *
 * Si nadie dice la frase corrida, la misma pasada se repite con sus palabras por separado.
 *
 * El índice compara palabras enteras, no fragmentos. Si no encuentra nada, la última pasada busca
 * la frase en cualquier lugar con una regex sin ancla. Esa regex recorre toda la colección cuando
 * la frase no existe, y por eso tiene un tope corto. Hasta el 24-12-2026 iba primera: toda palabra
 * rara («pfizer») tardaba más de 5 s.
 */
import { everyWordClause, identifierClause, searchWords, wordClause } from './contract-search'
import { procedureTitles } from './procedure-search'
import { safeRegex } from './query'

/** Campos donde busca `/api/search`. La regex y el respaldo miran los mismos. */
const SEARCH_FIELDS = ['tender.title', 'tender.description', 'buyer.name', 'ocid', 'awards.suppliers.name'] as const

/** Cómo salió la parte de contratos: índice de texto, regex completa o corte por tiempo. */
export type ContractMatch = 'word' | 'substring' | 'timeout'

/** Tope de la pasada por índice. Holgado: lo normal son milisegundos. */
export const WORD_BUDGET_MS = 3000

/** Tope de la regex sin ancla. Medido: un fragmento frecuente («ambulan») tarda 1,8 s en aparecer. */
export const SUBSTRING_BUDGET_MS = 2500

/** Una consulta de Mongoose es «thenable», no una Promise: alcanza con PromiseLike. */
export type FindContracts<T> = (filter: Record<string, unknown>, maxTimeMs: number) => PromiseLike<T[]>

/** True cuando Mongo cortó la consulta por `maxTimeMS` (código 50, MaxTimeMSExpired). */
export function isTimeLimitError(error: unknown): boolean {
  const e = error as { code?: unknown, codeName?: unknown, message?: unknown } | null
  if (!e || typeof e !== 'object') return false
  if (e.code === 50 || e.codeName === 'MaxTimeMSExpired') return true
  return typeof e.message === 'string' && e.message.includes('operation exceeded time limit')
}

function phraseClause(phrase: string): Record<string, unknown> {
  const regex = { $regex: safeRegex(phrase) }
  return { $or: SEARCH_FIELDS.map(field => ({ [field]: regex })) }
}

/** Filtro del respaldo: la frase en cualquier lugar de los campos. */
export function substringFilter(phrase: string): Record<string, unknown> {
  return phraseClause(phrase)
}

/** Filtro de la primera pasada: el índice de texto con la palabra más larga, y después la frase. */
export function wordFilter(phrase: string): Record<string, unknown> {
  return {
    // La palabra más larga suele ser la más rara, y por eso la que mejor acota.
    ...wordClause(searchWords(phrase)[0] ?? phrase),
    ...phraseClause(phrase),
  }
}

/**
 * Filtro para un OCID completo. El campo `ocid` tiene índice propio y no está en el de texto, así
 * que sin este atajo el identificador exacto sólo aparecería con la regex sin ancla.
 */
export function ocidFilter(phrase: string): Record<string, unknown> | null {
  const ocid = phrase.trim().toLowerCase()
  return /^ocds-[a-z0-9]+-\S+$/.test(ocid) ? { ocid } : null
}

/**
 * Filtro de una frase que nombra la compra o al proveedor: ocid, número de compra, RUT o número de
 * procedimiento. Todos tienen índice. Cualquier otra frase devuelve null.
 */
export function exactFilter(phrase: string): Record<string, unknown> | null {
  const titles = procedureTitles(phrase)
  return ocidFilter(phrase) ?? identifierClause(phrase) ?? (titles && { 'tender.title': { $in: titles } })
}

/** Corre una pasada. Devuelve `null` si Mongo la corta por tiempo. Cualquier otro error sube. */
async function findWithinBudget<T>(
  find: FindContracts<T>,
  filter: Record<string, unknown>,
  maxTimeMs: number,
): Promise<T[] | null> {
  try {
    return await find(filter, maxTimeMs)
  }
  catch (error) {
    if (!isTimeLimitError(error)) throw error
    return null
  }
}

/**
 * Busca por palabra y, si no aparece nada, por fragmento. `match: 'timeout'` avisa que la lista
 * vacía no prueba que la frase no exista: la última pasada no terminó de recorrer la colección.
 */
export async function searchContracts<T>(
  phrase: string,
  find: FindContracts<T>,
): Promise<{ hits: T[], match: ContractMatch }> {
  const exact = exactFilter(phrase)
  const named = exact && await findWithinBudget(find, exact, WORD_BUDGET_MS)
  if (named?.length) return { hits: named, match: 'word' }

  const byWord = await findWithinBudget(find, wordFilter(phrase), WORD_BUDGET_MS)
  if (byWord?.length) return { hits: byWord, match: 'word' }

  const everyWord = everyWordClause(phrase)
  if (everyWord) {
    const separate = await findWithinBudget(find, { ...wordClause(searchWords(phrase)[0]!), ...everyWord }, WORD_BUDGET_MS)
    if (separate?.length) return { hits: separate, match: 'word' }
  }

  const bySubstring = await findWithinBudget(find, substringFilter(phrase), SUBSTRING_BUDGET_MS)
  if (bySubstring) return { hits: bySubstring, match: 'substring' }
  return { hits: [], match: 'timeout' }
}
