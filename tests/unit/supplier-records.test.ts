/**
 * Un RUT de 12 dígitos encuentra su ficha, en la grafía que tenga el corpus.
 *
 * `call_bidders` guarda el RUT pelado y ninguna ficha usa esa grafía. El 22-12-2026
 * los 9.311 oferentes con RUT enlazaban a un 404.
 */
import assert from 'node:assert/strict'
import { mainSupplierRecord } from '../../app/server/utils/query'
import { groupOtherRecords } from '../../app/utils/other-records'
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
const A = { supplierId: 'R/214803890012', totalContracts: 479, totalValue: 100, years: [2024, 2010] }
const B = { supplierId: 'R/214803890012 ', totalContracts: 1, totalValue: 5, years: [2009] }
const C = { supplierId: 'R214803890012', totalContracts: 9, totalValue: 7, years: [2025] }

// En la ficha nueva, las dos viejas son un solo aviso con un solo enlace.
assert.deepEqual(groupOtherRecords([A, B], C.supplierId), [
  { supplierId: A.supplierId, totalContracts: 480, totalValue: 105, years: [2009, 2010, 2024], linkable: true },
])
// En la ficha vieja, el aviso de su gemela con espacio no enlaza a la misma página.
assert.deepEqual(groupOtherRecords([B, C], A.supplierId).map(r => [r.supplierId, r.linkable]), [
  [A.supplierId, false],
  [C.supplierId, true],
])
assert.deepEqual(groupOtherRecords([], A.supplierId), [])

console.log('supplier-records: ok')
