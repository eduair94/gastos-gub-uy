/**
 * Buscar un organismo por su nombre en el explorador de contratos.
 *
 * La búsqueda de texto no sirve para eso: «intendencia» y «salto» son palabras comunes, y las compras de
 * Salto son pocas entre 2,2 M. El 01-01-2027 tardaba de 5 a 7 s y salía sin total. El índice por organismo
 * contesta en menos de 50 ms, también para los ministerios, que tienen hasta 77 oficinas.
 */
import { ReleaseModel } from '../../../shared/models/release'
import { organismsNamed } from '../../../shared/organism-body'
import { significantWords } from '../../../shared/utils/text'
import { isTimeLimitError } from './search-contracts'
import { createSharedCache } from './shared-cache'

export type NamedOrganism = NonNullable<ReturnType<typeof organismsNamed>>

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * Todos los organismos que tienen alguna compra o llamado, con su nombre más nuevo. `buyer_patterns` no
 * sirve: le faltan los que publican llamados y ninguna adjudicación, como la Intendencia de Soriano.
 */
const organisms = createSharedCache<Array<{ id: string, name: string }>>({
  prefix: 'organism-names:v1',
  freshMs: DAY_MS,
  keepMs: 7 * DAY_MS,
  isComplete: list => list.length > 0,
  store: () => useStorage('apiCache'),
})

/** Salta de un organismo al siguiente por el índice `buyer.id_1_date_-1`: 61 ms para 413. */
async function readOrganisms(): Promise<Array<{ id: string, name: string }>> {
  const rows: Array<{ _id: unknown, name?: unknown }> = await ReleaseModel.aggregate([
    { $sort: { 'buyer.id': 1, 'date': -1 } },
    { $group: { _id: '$buyer.id', name: { $first: '$buyer.name' } } },
  ], { maxTimeMS: 2000 })
  return rows.flatMap(({ _id, name }) => typeof _id === 'string' && typeof name === 'string' ? [{ id: _id, name }] : [])
}

/**
 * Las publicaciones de un organismo que no se alcanzan a sumar en el tope de 10 s. Medido el 01-01-2027:
 * ASSE (478.562) y el Ministerio del Interior (270.792) cortan, y el respaldo tardaba hasta 26 s.
 * La Intendencia de Montevideo (209.558) suma en 4,5 s.
 */
const MAX_PUBLICATIONS_TO_TOTAL = 250_000

/** Cuenta sólo las claves del índice por organismo: 64 ms para ASSE. Si Mongo no llega ni a eso, tampoco llega a sumar. */
export async function isTooLargeToTotal(ids: string[]): Promise<boolean> {
  try {
    const counted = await ReleaseModel.countDocuments(
      { 'buyer.id': { $in: ids } },
      { limit: MAX_PUBLICATIONS_TO_TOTAL + 1, maxTimeMS: 2000 },
    )
    return counted > MAX_PUBLICATIONS_TO_TOTAL
  }
  catch (error) {
    if (isTimeLimitError(error)) return true
    throw error
  }
}

/** El filtro por organismo de una frase que nombra a uno, o null. Un corte por tiempo también es null: sigue la búsqueda de texto. */
export async function organismClause(phrase: string): Promise<{ clause: Record<string, unknown>, named: NamedOrganism } | null> {
  if (significantWords(phrase).length < 2) return null
  try {
    const { data } = await organisms('all', readOrganisms)
    const named = organismsNamed(phrase, data)
    return named && { clause: { 'buyer.id': { $in: named.ids } }, named }
  }
  catch (error) {
    if (isTimeLimitError(error)) return null
    throw error
  }
}
