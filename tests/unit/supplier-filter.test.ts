/**
 * El filtro de proveedor del explorador.
 *
 * El 24-12-2026 el filtro ofrecía 1.000 de ~44.000 proveedores y SACEEM daba «Sin opciones». La
 * ficha de un proveedor con RUT en la grafía de 2025 (`R210002980010`) enlazaba a una lista vacía,
 * porque la API leía ese id como un nombre.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isSupplierId, rutFromSupplierId, supplierFilterValue } from '../../shared/utils/supplier-id'
import { chosenSuppliers } from '../../app/server/api/contracts/index.get'
import { supplierOptions } from '../../app/utils/supplier-options'

// Las formas de id que hay en el registro.
for (const id of ['R/210002980010', 'R210002980010', '210002980010', 'R/ 216195010018', 'X/CHECHE-116.346.864',
  'XUSA880062109', 'C/1.018.225-6', 'C/0000', 'T05004', 'G/255', 'X/USATAX ID 52-1293890']) {
  assert.ok(isSupplierId(id), `${id} es un id`)
}
// Los nombres, incluso con barra o números.
for (const name of ['SACEEM', '3M URUGUAY S.A.', 'PEREZ, JUAN S/N 12345', 'A/B', 'CONSORCIO 2020', 'A.N.C.A.P.']) {
  assert.equal(isSupplierId(name), false, `${name} es un nombre`)
}

assert.equal(rutFromSupplierId('R/210002980010 '), '210002980010')
assert.equal(rutFromSupplierId('R210002980010'), '210002980010')
assert.equal(rutFromSupplierId('X/CHECHE-116.346.864'), null)

// Un proveedor sin id legible filtra por nombre: con el id la API devolvería 0.
assert.equal(supplierFilterValue('R/ICONO PRINT', 'ICONO PRINT'), 'ICONO PRINT')

// La API: el RUT solo trae todas las grafías, en `suppliers` y en `supplierIds`. `supplierIds` daba 0.
for (const param of ['suppliers', 'supplierIds']) {
  assert.deepEqual(chosenSuppliers({ [param]: '210002980010' }).ids,
    ['R/210002980010', 'R/210002980010 ', 'R210002980010', '210002980010'], param)
  // La ficha de un registro cuenta sólo sus compras.
  assert.deepEqual(chosenSuppliers({ [param]: 'R/210002980010' }).ids, ['R/210002980010'], param)
}

// Las dos grafías son una sola opción y sus compras se suman.
assert.deepEqual(supplierOptions([
  { value: 'R/210002980010', label: 'SACEEM', meta: { totalContracts: 120 } },
  { value: 'X/CHECHE-116.346.864', label: 'VITOL S.A.', meta: { totalContracts: 20 } },
  { value: 'R210002980010', label: 'SACEEM', meta: { totalContracts: 19 } },
]), [
  { value: '210002980010', name: 'SACEEM', contracts: 139 },
  { value: 'X/CHECHE-116.346.864', name: 'VITOL S.A.', contracts: 20 },
])

// El filtro no vuelve a la lista fija.
const rail = readFileSync(join(__dirname, '../../app/components/FilterRail.vue'), 'utf8')
assert.match(rail, /<SupplierAutocomplete/)
assert.doesNotMatch(rail, /options\?\.suppliers/)

console.log('supplier-filter: ok')
