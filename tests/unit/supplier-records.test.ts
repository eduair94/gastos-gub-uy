/**
 * Un RUT de 12 dígitos encuentra su ficha, en la grafía que tenga el corpus.
 *
 * `call_bidders` guarda el RUT pelado y ninguna ficha usa esa grafía. El 22-12-2026
 * los 9.311 oferentes con RUT enlazaban a un 404.
 */
import assert from 'node:assert/strict'
import { mainSupplierRecord } from '../../app/server/utils/query'
import { canonicalSupplierRows, combineSupplierRecords } from '../../shared/utils/combine-supplier-records'
import { supplierPath } from '../../shared/utils/supplier-path'

const RUT = '213300470015'
const OLD = { supplierId: `R/${RUT}`, totalContracts: 219 }
const NEW = { supplierId: `R${RUT}`, totalContracts: 10 }

// Con dos fichas gana la que tiene más contratos, en cualquier orden de lectura.
assert.equal(mainSupplierRecord([OLD, NEW], RUT)?.supplierId, OLD.supplierId)
assert.equal(mainSupplierRecord([NEW, OLD], RUT)?.supplierId, OLD.supplierId)
assert.equal(mainSupplierRecord([OLD, { ...NEW, totalContracts: 500 }], RUT)?.supplierId, NEW.supplierId)

// Con el mismo conteo el resultado es estable.
const tie = { ...NEW, totalContracts: 219 }
assert.equal(mainSupplierRecord([tie, OLD], RUT)?.supplierId, OLD.supplierId)
assert.equal(mainSupplierRecord([OLD, tie], RUT)?.supplierId, OLD.supplierId)

// Una ficha sin conteo no gana ni rompe el orden.
assert.equal(mainSupplierRecord([{ supplierId: `R/${RUT}` }, NEW], RUT)?.supplierId, NEW.supplierId)

// Una lista mezclada no presta la ficha de otro RUT, y sin ficha devuelve null.
const other = { supplierId: 'R/214671740019', totalContracts: 9999 }
assert.equal(mainSupplierRecord([other, NEW], RUT)?.supplierId, NEW.supplierId)
assert.equal(mainSupplierRecord([other], RUT), null)
assert.equal(mainSupplierRecord([], RUT), null)

// El enlace de un oferente apunta a una ruta que existe, nunca al RUT pelado.
assert.equal(supplierPath(mainSupplierRecord([OLD, NEW], RUT)!.supplierId), `/suppliers/R/${RUT}`)

// RUT real con tres fichas: una lleva un espacio al final y su URL es la de la primera.
const A = { supplierId: 'R/214803890012', totalContracts: 479, totalValue: 100, years: [2024, 2010], buyers: ['1-1', '2-1'], directAwardCount: 3, tenderAwardCount: 0 }
const B = { supplierId: 'R/214803890012 ', totalContracts: 1, totalValue: 5, years: [2009], buyers: ['1-1'], directAwardCount: 0, tenderAwardCount: 1 }
const C = { supplierId: 'R214803890012', totalContracts: 10, totalValue: 385, years: [2025, 2024], buyers: ['2-1', '3-1'], directAwardCount: 1, tenderAwardCount: 0 }

// La empresa es la suma de sus fichas. Los años y los organismos repetidos cuentan una vez.
const whole = combineSupplierRecords([C, B, A])
assert.deepEqual(whole, {
  canonicalId: 'R/214803890012',
  supplierIds: ['R214803890012', 'R/214803890012'],
  totalContracts: 490,
  totalValue: 490,
  avgContractValue: 1,
  years: [2009, 2010, 2024, 2025],
  yearCount: 4,
  buyerCount: 3,
  directAwardCount: 4,
  tenderAwardCount: 1,
  onlyDirectAward: false,
})

// La URL canónica no depende del orden de lectura ni de qué ficha tiene más contratos.
for (const order of [[A, C], [C, A], [{ ...C, totalContracts: 9999 }, A]]) {
  assert.equal(combineSupplierRecords(order).canonicalId, 'R/214803890012')
}
// `R/… ` no tiene una URL propia: si hay otra grafía, manda la otra.
assert.equal(combineSupplierRecords([B, C]).canonicalId, C.supplierId)
assert.equal(combineSupplierRecords([C]).canonicalId, C.supplierId, 'sin la grafía vieja manda la que existe')

// Una sola licitación en cualquier ficha apaga la señal de «sólo compra directa».
assert.equal(combineSupplierRecords([A, C]).onlyDirectAward, true)
assert.equal(combineSupplierRecords([{ ...A, directAwardCount: 0 }]).onlyDirectAward, false, 'sin compras directas no hay señal')

// Una ficha que el job dejó de escribir no suma: su compra ya está en la otra ficha.
const now = '2026-12-31T15:32:44Z'
const live = { supplierId: 'R/080260400015', totalContracts: 1, totalValue: 9781627, lastUpdated: now }
const left = { supplierId: 'R080260400015', totalContracts: 1, totalValue: 9781627, lastUpdated: '2026-07-18T21:32:24Z' }
for (const order of [[live, left], [left, live]]) {
  const { totalValue, totalContracts, supplierIds } = combineSupplierRecords(order)
  assert.deepEqual([totalValue, totalContracts, supplierIds], [9781627, 1, [live.supplierId]])
}
// Dos fichas de la misma corrida suman, aunque el job las escriba con segundos de diferencia.
assert.equal(combineSupplierRecords([live, { ...left, lastUpdated: '2026-12-31T15:32:43Z' }]).totalContracts, 2)
assert.equal(combineSupplierRecords([left]).totalContracts, 1, 'una ficha sola se muestra, aunque sea vieja')

// Un id extranjero, sin RUT, y una ficha sin campos opcionales no rompen la suma.
const foreign = combineSupplierRecords([{ supplierId: 'X/USA35-2602169', totalContracts: 0, totalValue: 0 }])
assert.deepEqual([foreign.canonicalId, foreign.avgContractValue, foreign.buyerCount], ['X/USA35-2602169', 0, 0])

// El sitemap lista una URL por empresa, con la fecha de su última adjudicación en cualquier grafía.
const rows = canonicalSupplierRows([
  { supplierId: C.supplierId, lastAwardAt: '2026-12-01' },
  { supplierId: A.supplierId, lastAwardAt: '2024-05-01' },
  { supplierId: B.supplierId, lastAwardAt: null },
  { supplierId: 'X/USA35-2602169' },
  { supplierId: 'X/USA35-2602160' },
])
assert.deepEqual(rows.map(r => [r.supplierId, r.lastAwardAt]), [
  ['R/214803890012', '2026-12-01'],
  ['X/USA35-2602169', undefined],
  ['X/USA35-2602160', undefined],
])

console.log('supplier-records: ok')
