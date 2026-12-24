import { normalizeText } from '../../shared/utils/text'

/** Los textos de un renglón de compra por los que se puede buscar. */
export interface ItemLine {
  description?: string
  code?: string
  codeDescription?: string
  unitName?: string
}

/** Las palabras de una búsqueda, sin tildes ni mayúsculas: «unguento» encuentra «UNGÜENTO». */
function searchTokens(phrase: string): string[] {
  return normalizeText(phrase).split(' ').filter(Boolean)
}

function lineText(line: ItemLine): string {
  return normalizeText([line.description, line.code, line.codeDescription, line.unitName].filter(Boolean).join(' '))
}

/** Los renglones que tienen todas las palabras. Sin palabras, la misma lista. */
export function filterLines<T extends ItemLine>(lines: T[], phrase: string): T[] {
  const tokens = searchTokens(phrase)
  return tokens.length
    ? lines.filter((line) => {
      const text = lineText(line)
      return tokens.every(token => text.includes(token))
    })
    : lines
}

/**
 * Los mismos renglones, primero los que tienen más palabras. Un empate conserva el orden.
 *
 * El explorador muestra tres renglones por compra. Sin este orden, el que coincide con la búsqueda
 * puede ser el noveno y no se ve por qué apareció la compra.
 */
export function orderLinesByMatch<T extends ItemLine>(lines: T[], phrase: string): T[] {
  const tokens = searchTokens(phrase)
  if (!tokens.length) return lines
  const score = (line: T) => {
    const text = lineText(line)
    return tokens.filter(token => text.includes(token)).length
  }
  return lines
    .map((line, index) => ({ line, index, score: score(line) }))
    .sort((a, b) => (b.score - a.score) || (a.index - b.index))
    .map(entry => entry.line)
}
