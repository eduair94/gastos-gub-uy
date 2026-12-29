/**
 * Un filtro que casi no acota no abre un plan propio (GASTOS-GUB-4).
 *
 * El 29-12-2026 un artículo en dólares corría diez planes y leía diez veces las compras que usaba.
 */
import assert from 'node:assert/strict'
import { buildContractFilters, toMatchDocument } from '../../app/server/api/contracts/index.get'
import { planClauses } from '../../app/server/utils/plan-clauses'

/** Los campos que Mongo puede buscar con un índice: los que no van dentro de `$expr`. */
const indexable = (query: Record<string, unknown>) =>
  ((toMatchDocument(buildContractFilters(query)).$and ?? []) as Record<string, unknown>[])
    .map(clause => Object.keys(clause)[0]!).filter(field => field !== '$expr').sort()

const BROAD = { tag: 'award', hasAmount: 'true', currency: 'USD' }

assert.deepEqual(indexable({ ...BROAD, categoryId: '43576' }), ['awards.items.classification.id'])
assert.deepEqual(indexable({ ...BROAD, buyerIds: '18-1' }), ['buyer.id'])
assert.deepEqual(indexable({ tag: 'award', suppliers: 'BIOXEL S A', categoryId: '16903' }),
  ['awards.items.classification.id', 'awards.suppliers.name'])
assert.deepEqual(indexable({ tag: 'award', supplierIds: 'R211958430010', hasReiteracion: '1' }),
  ['awards.documents.documentType', 'awards.suppliers.id'])
assert.deepEqual(indexable({ tag: 'award', buyers: 'Intendencia de Rivera', buyerIds: '93-1' }), ['$or'],
  'por nombre o por id: acotan las dos ramas')
assert.deepEqual(indexable({ tag: 'award', category: 'O', year: '2025' }),
  ['awards.items.classification.description', 'sourceYear'], 'el año no se toca')

// Sin un filtro que acote, los índices anchos son los que sirven.
assert.deepEqual(indexable(BROAD), ['amount.currencies', 'amount.hasAmounts', 'tag'])
assert.deepEqual(indexable({ tag: 'award', year: '2025' }), ['sourceYear', 'tag'])
assert.deepEqual(indexable({ tag: 'award', category: '*vinilo*' }), ['awards.items.classification.description', 'tag'],
  'un patrón lee el índice entero: no acota')

// Un valor raro conserva su índice: con el organismo más grande es el que contesta rápido.
assert.deepEqual(indexable({ tag: 'award', currency: 'CHF', buyerIds: '98-1' }), ['amount.currencies', 'buyer.id'])
assert.deepEqual(indexable({ tag: 'awardUpdate', buyerIds: '98-1' }), ['buyer.id', 'tag'])
assert.deepEqual(indexable({ currency: 'CHF,USD', buyerIds: '98-1' }), ['buyer.id'], 'con un valor ancho en la lista ya no acota')
assert.deepEqual(indexable({ tag: 'award', hasReiteracion: '1' }), ['awards.documents.documentType', 'tag'],
  'el tipo de documento no acota')

const buyers = (count: number) => Array.from({ length: count }, (_, i) => `${i}-1`)
assert.deepEqual(indexable({ currency: 'USD', buyerIds: buyers(30) }), ['buyer.id'])
assert.deepEqual(indexable({ currency: 'USD', buyerIds: buyers(31) }), ['amount.currencies', 'buyer.id'], 'una lista larga no acota')

// La condición calculada pide lo mismo, y un valor del visitante nunca se evalúa como expresión.
const [, tag] = planClauses([{ ocid: { $in: ['x'] } }, { tag: { $in: ['$ocid', 'award'] } }])
assert.deepEqual(tag, { $expr: { $gt: [{ $size: { $setIntersection: [
  { $cond: [{ $isArray: '$tag' }, '$tag', ['$tag']] },
  { $literal: ['$ocid', 'award'] },
] } }, 0] } })

// Los filtros originales no cambian: son la clave de la caché del resumen.
assert.deepEqual(buildContractFilters({ tag: 'award', categoryId: '1' }).and.at(-1), { tag: { $in: ['award'] } })

console.log('plan-clauses: ok')
