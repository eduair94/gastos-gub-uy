/**
 * Saca de la carrera de planes a los filtros que casi no acotan.
 *
 * Mongo prueba a la vez un plan por cada índice que sirva a algún filtro, y cada plan lee sus propias
 * compras hasta que uno termina. Casi toda consulta trae `tag: award`, que deja 1,4 M de compras: sus
 * índices no ganan nunca contra un artículo o un organismo, pero leen lo mismo que el que gana.
 *
 * Medido el 29-12-2026 en producción con el artículo 43576 en dólares: diez planes leían 27.770 compras
 * para usar 2.777. Con los datos en memoria son 0,3 s. Con la memoria del servidor agotada por otro
 * proceso eran 15 s y un error (GASTOS-GUB-4).
 *
 * Un `$expr` con un valor calculado nunca usa un índice. El filtro sigue valiendo y no abre un plan.
 */

type Clause = Record<string, unknown>

/**
 * Campos que acotan solos cuando el filtro nombra valores exactos. Todos tienen índice.
 * El tipo de documento no entra: `awardNotice` solo deja pasar medio millón de compras.
 */
const LEADING_FIELDS = new Set([
  'awards.items.classification.id',
  'awards.items.classification.description',
  'buyer.id',
  'buyer.name',
  'awards.suppliers.id',
  'awards.suppliers.name',
  'ocid',
])

/**
 * Una lista más larga junta demasiadas compras para acotar. Con 30 organismos y dólares el cambio no
 * mueve el tiempo. Con 100, sin el índice de la moneda, la cuenta pasaba de 0,15 a 2,3 s.
 */
const MAX_LEADING_VALUES = 30

/**
 * Los valores que dejan pasar más de 150.000 compras. Los demás conservan su índice: con el organismo
 * más grande y una moneda rara, ese índice contesta en 4 ms y sin él la consulta tarda de 1 a 5 s.
 */
const BROAD_VALUES: Record<string, Set<unknown>> = {
  'tag': new Set(['award', 'tender', 'tenderUpdate']),
  'amount.hasAmounts': new Set([true]),
  'amount.currencies': new Set(['UYU', 'USD']),
}

function onlyEntry(clause: Clause): [string, unknown] | null {
  const entries = Object.entries(clause)
  return entries.length === 1 ? entries[0]! : null
}

/** Los valores exactos que pide una condición, o null si pide un rango o un patrón. */
function exactValues(condition: unknown): unknown[] | null {
  if (typeof condition === 'string' || typeof condition === 'boolean') return [condition]
  const values = (condition as { $in?: unknown } | null)?.$in
  if (!Array.isArray(values) || !values.length || Object.keys(condition as object).length !== 1) return null
  return values.some(value => value instanceof RegExp) ? null : values
}

/** Un `$or` acota sólo si acotan todas sus ramas: así llega «organismo por nombre o por id». */
function leads(clause: Clause): boolean {
  const entry = onlyEntry(clause)
  if (!entry) return false
  const [field, condition] = entry
  if (field === '$or') return (condition as Clause[]).every(leads)
  const values = LEADING_FIELDS.has(field) ? exactValues(condition) : null
  return values !== null && values.length <= MAX_LEADING_VALUES
}

/** La misma condición sin índice posible. Vale para un campo suelto y para una lista, como en `$in`. */
function computed(field: string, values: unknown[]): Clause {
  const path = `$${field}`
  const present = { $cond: [{ $isArray: path }, path, [path]] }
  return { $expr: { $gt: [{ $size: { $setIntersection: [present, { $literal: values }] } }, 0] } }
}

/** Las mismas cláusulas, sin los índices que sólo suman lecturas. Sin un filtro que acote no cambia nada. */
export function planClauses(and: Clause[]): Clause[] {
  if (!and.some(leads)) return and
  return and.map((clause) => {
    const entry = onlyEntry(clause)
    const broad = entry && BROAD_VALUES[entry[0]]
    const values = broad ? exactValues(entry[1]) : null
    return values?.some(value => broad!.has(value)) ? computed(entry![0], values) : clause
  })
}
