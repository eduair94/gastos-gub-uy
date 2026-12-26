/**
 * La búsqueda de /suppliers encuentra un proveedor por su RUT, escrito como lo escribe una persona.
 * Un texto con `(`, `[` o `*` busca en el nombre como texto literal y no rompe la regex.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { casoToQueryParams } from '../../app/server/utils/casos'
import { curroToQueryParams } from '../../app/server/utils/curros'
import { escapeRegex, searchPattern, nameSearchFilter, wordsRegex, rutFromSearch, rutFromSearchBox, allSupplierSpellings, supplierIdSpellings, supplierIdsForRut, supplierSearchFilter } from '../../app/server/utils/query'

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

// Una planilla borra el cero inicial. El cuadro de búsqueda lo repone si el dígito verificador cierra.
for (const typed of ['020529010016', '20529010016', '20.529.010.016', 'R/20529010016']) {
  assert.equal(rutFromSearchBox(typed), '020529010016', `${typed} es un RUT con cero inicial`)
}
for (const typed of ['20529010017', '59824001234', '2159768800', 'replast', '']) {
  assert.equal(rutFromSearchBox(typed), null, `${JSON.stringify(typed)} no es un RUT`)
}
// Un id de 11 dígitos existe en el registro: su ficha no puede cambiar de proveedor.
assert.equal(rutFromSearch('R/20529010016'), null)

// Las cuatro grafías del corpus, incluida la del espacio final.
assert.deepEqual(supplierIdsForRut(RUT), [`R/${RUT}`, `R/${RUT} `, `R${RUT}`, RUT])

// Una lista curada escribe una sola grafía. El caso de Artigas perdía las compras de 2026.
for (const id of [`R/${RUT}`, `R${RUT}`, RUT]) assert.deepEqual(supplierIdSpellings(id), supplierIdsForRut(RUT))
assert.deepEqual(supplierIdSpellings('X/BRA83.472.803/0001-76'), ['X/BRA83.472.803/0001-76', 'XBRA83.472.803/0001-76'])
assert.deepEqual(supplierIdSpellings('XBRA83.472.803/0001-76'), ['X/BRA83.472.803/0001-76', 'XBRA83.472.803/0001-76'])
assert.deepEqual(allSupplierSpellings([`R/${RUT}`, `R${RUT}`]), supplierIdsForRut(RUT), 'sin repetir')
for (const params of [curroToQueryParams({ supplierIds: [`R/${RUT}`] }), casoToQueryParams({ supplierIds: [`R/${RUT}`] })]) {
  assert.deepEqual(params.supplierIds, supplierIdsForRut(RUT), 'los casos curados buscan las cuatro grafías')
}

// Los caracteres que daban 500 ahora forman una regex válida y literal.
for (const typed of ['(', 'a[', '*', 'S.R.L. (en formación)', '(a+)+$']) {
  const rx = new RegExp(escapeRegex(typed), 'i')
  assert.ok(rx.test(`x ${typed} y`), `${typed} coincide consigo mismo`)
}
assert.equal(new RegExp(escapeRegex('S.A.'), 'i').test('SXAX'), false, 'el punto es literal')

// El filtro que comparten el listado y el autocompletado.
assert.deepEqual(supplierSearchFilter('21-597688-0017'), { supplierId: { $in: supplierIdsForRut(RUT) } })
assert.deepEqual(supplierSearchFilter(' a[ '), { name: { $regex: searchPattern('a['), $options: 'i' } })
// Todas las palabras, en cualquier orden. «juan perez» daba 0 proveedores y «perez juan» 7.
assert.ok(wordsRegex('juan perez').test('PEREZ GOMEZ, JUAN'))
assert.ok(wordsRegex('intendencia rocha').test('Intendencia de Rocha'))
assert.equal(wordsRegex('intendencia rocha').test('Intendencia de Salto'), false)
assert.equal(wordsRegex('a+ (b').test('AAB'), false, 'cada palabra va escapada')
assert.deepEqual(nameSearchFilter('('), { name: { $regex: '\\(', $options: 'i' } })
for (const empty of ['', '   ', undefined, ['a', 'b']]) {
  assert.equal(supplierSearchFilter(empty), null)
  assert.equal(nameSearchFilter(empty), null)
}

// Ningún endpoint vuelve a pasar el texto del visitante crudo a `$regex`.
for (const file of ['buyers/index.get.ts', 'suppliers/index.get.ts', 'suppliers/autocomplete.get.ts']) {
  const src = readFileSync(join(__dirname, '../../app/server/api', file), 'utf8')
  assert.ok(!/\$regex:\s*(search(?!Pattern\()|String\(|`\^\$\{(?!escapeRegex))/.test(src), `${file} usa una regex cruda`)
}

console.log('supplier-search: ok')
