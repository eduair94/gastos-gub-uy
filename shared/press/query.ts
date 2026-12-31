/** Los filtros de `/api/prensa`, desde la dirección hasta la consulta de Mongo. Es puro. */
import { parseQueryList } from '../utils/query-list'
import { outletById } from './outlets'
import { terms } from './text'

export const PRESS_TYPES = ['prensa', 'oficial'] as const

/** Un parámetro mal escrito. La API contesta 400: ignorarlo devolvería el archivo entero como si fuera el resultado. */
export class PressQueryError extends Error {}

const DAY = /^\d{4}-\d{2}-\d{2}$/

/** El comienzo de ese día en Montevideo. */
function dayStart(name: string, raw: string): Date {
  const date = DAY.test(raw) ? new Date(`${raw}T00:00:00-03:00`) : new Date(Number.NaN)
  if (Number.isNaN(date.getTime())) throw new PressQueryError(`\`${name}\` debe ser una fecha AAAA-MM-DD`)
  return date
}

/** Una palabra larga vale por su comienzo: «importador» encuentra «importadores». `foldText` ya sacó todo signo. */
const wordFilter = (word: string) => (word.length >= 5 ? { terms: { $regex: `^${word}` } } : { terms: word })

export function pressFilter(query: Record<string, unknown>): Record<string, unknown> {
  const text = (name: string) => (typeof query[name] === 'string' ? (query[name] as string).trim() : '')
  const and: Record<string, unknown>[] = []

  if (text('q')) {
    const words = terms(text('q').slice(0, 120)).slice(0, 8)
    // «de la» no tiene ninguna palabra buscable. Sin esto devolvería todo el archivo.
    if (!words.length) throw new PressQueryError('`q` necesita una palabra que distinga notas. «de», «que» y «uruguay» no alcanzan')
    and.push(...words.map(wordFilter))
  }
  const outlets = parseQueryList(query.medio, true)
  for (const id of outlets) if (!outletById(id)) throw new PressQueryError(`\`medio\` desconocido: ${id.slice(0, 40)}. Los valores están en /api/prensa/medios`)
  if (outlets.length) and.push({ outletId: { $in: outlets } })

  if (text('tipo')) {
    if (!(PRESS_TYPES as readonly string[]).includes(text('tipo'))) throw new PressQueryError('`tipo` acepta prensa u oficial')
    and.push({ sourceType: text('tipo') })
  }
  if (['1', 'true'].includes(text('politica'))) and.push({ political: true })

  const from = text('desde') ? dayStart('desde', text('desde')) : null
  const to = text('hasta') ? dayStart('hasta', text('hasta')) : null
  if (from || to) {
    and.push({ publishedAt: { ...(from && { $gte: from }), ...(to && { $lt: new Date(to.getTime() + 24 * 60 * 60 * 1000) }) } })
  }
  return and.length ? { $and: and } : {}
}
