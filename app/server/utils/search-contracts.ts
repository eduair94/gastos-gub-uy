/**
 * Búsqueda de contratos para `/api/search`, con un respaldo cuando Mongo corta por tiempo.
 *
 * La primera pasada es una regex sin ancla sobre 2,1 M de releases. Con una palabra frecuente
 * encuentra los primeros resultados enseguida. Con una palabra rara («laguzzi») recorre toda la
 * colección y llega al tope de tiempo. Antes ese corte devolvía un 500 y tiraba también a los
 * proveedores y organismos que sí aparecían.
 *
 * El respaldo usa el índice de texto de `releases`, igual que `/api/contracts?search=`: el índice
 * acota los candidatos con la palabra más larga y la regex revisa la frase entera en los mismos
 * campos. El índice compara palabras enteras, no fragmentos. Por eso va segundo y no primero.
 */
import { searchWords, wordClause } from './contract-search'
import { safeRegex } from './query'

/** Campos donde busca `/api/search`. La regex y el respaldo miran los mismos. */
const SEARCH_FIELDS = ['tender.title', 'tender.description', 'buyer.name', 'ocid'] as const

/** Cómo salió la parte de contratos: regex completa, índice de texto o corte en las dos. */
export type ContractMatch = 'substring' | 'word' | 'timeout'

/** Una consulta de Mongoose es «thenable», no una Promise: alcanza con PromiseLike. */
export type FindContracts<T> = (filter: Record<string, unknown>) => PromiseLike<T[]>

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

/** Filtro de la primera pasada: la frase en cualquier lugar de los campos. */
export function substringFilter(phrase: string): Record<string, unknown> {
  return phraseClause(phrase)
}

/** Filtro del respaldo: el índice de texto con la palabra más larga, y después la frase. */
export function wordFilter(phrase: string): Record<string, unknown> {
  return {
    // La palabra más larga suele ser la más rara, y por eso la que mejor acota.
    ...wordClause(searchWords(phrase)[0] ?? phrase),
    ...phraseClause(phrase),
  }
}

/**
 * Corre la regex y, si Mongo corta por tiempo, el respaldo por índice de texto. Si el respaldo
 * también corta, devuelve una lista vacía con `match: 'timeout'`. Cualquier otro error sube.
 */
export async function searchContracts<T>(
  phrase: string,
  find: FindContracts<T>,
): Promise<{ hits: T[], match: ContractMatch }> {
  try {
    return { hits: await find(substringFilter(phrase)), match: 'substring' }
  }
  catch (error) {
    if (!isTimeLimitError(error)) throw error
  }
  try {
    return { hits: await find(wordFilter(phrase)), match: 'word' }
  }
  catch (error) {
    if (!isTimeLimitError(error)) throw error
    return { hits: [], match: 'timeout' }
  }
}
