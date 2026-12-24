import { safeRegex, sanitizeSearch } from '../query'
import type { CasoDef } from './types'

/**
 * El filtro de texto de las fichas. Cada palabra tiene que estar en algún campo, en cualquier
 * orden y sin mirar las tildes: «educacion» encontraba 1 ficha y «educación», 23.
 */
export function casoMatcher(search: unknown): (caso: CasoDef) => boolean {
  const words = (sanitizeSearch(search) ?? '').split(/\s+/).filter(Boolean).map(word => safeRegex(word))
  return (c) => {
    if (!words.length) return true
    const text = [
      c.es.title, c.es.dek, c.en.title, c.en.dek,
      ...c.organisms, ...(c.suppliersNamed ?? []), c.amountReported ?? '',
    ].join(' ')
    return words.every(word => word.test(text))
  }
}
