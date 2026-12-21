/**
 * La búsqueda de /suppliers encuentra un proveedor por su RUT, escrito como lo escribe una persona.
 * Un texto con `(`, `[` o `*` busca en el nombre como texto literal y no rompe la regex.
 */
import assert from 'node:assert/strict'
import { escapeRegex, rutFromSearch, supplierIdsForRut } from '../../app/server/utils/query'

const RUT = '215976880017'

// Las formas en que una persona escribe el mismo RUT.
for (const typed of [
  '215976880017',
  '21-597688-0017',
  '21.597.688.0017',
  '21 597688 0017',
  'R215976880017',
  'r/215976880017',
  'R/ 21-597688-0017',
  '  215976880017  ',
]) {
  assert.equal(rutFromSearch(typed), RUT, `${JSON.stringify(typed)} es un RUT`)
}

// No son un RUT: el texto sigue en la búsqueda por nombre.
for (const typed of [
  'replast',
  '2159768800',        // 10 dígitos
  '2159768800171',     // 13 dígitos
  'R/21597688001A',
  'Cooperativa 215976880017',
  '',
  '(',
]) {
  assert.equal(rutFromSearch(typed), null, `${JSON.stringify(typed)} no es un RUT`)
}

// Las cuatro grafías del corpus, incluida la del espacio final.
assert.deepEqual(supplierIdsForRut(RUT), [`R/${RUT}`, `R/${RUT} `, `R${RUT}`, RUT])

// Los caracteres que daban 500 ahora forman una regex válida y literal.
for (const typed of ['(', 'a[', '*', 'S.R.L. (en formación)', '(a+)+$']) {
  const rx = new RegExp(escapeRegex(typed), 'i')
  assert.ok(rx.test(`x ${typed} y`), `${typed} coincide consigo mismo`)
}
assert.equal(new RegExp(escapeRegex('S.A.'), 'i').test('SXAX'), false, 'el punto es literal')

console.log('supplier-search: ok')
