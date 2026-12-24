/**
 * Un renglón sin catalogar no enlaza a un producto.
 *
 * El 24-12-2026 unas 250.000 fichas de contrato enlazaban a `/products/0`, que da 404, y el filtro
 * «Rubro» de los contactos abría con «RENOVACION DE 52 LICENCIAS…», el texto de una compra cualquiera.
 */
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { catalogCode } from '../../shared/utils/catalog-code'

for (const raw of ['0', ' 0 ', '', '  ', 'UNKNOWN', null, undefined]) assert.equal(catalogCode(raw), '')
assert.equal(catalogCode(' 26627 '), '26627')
assert.equal(catalogCode('10'), '10')

// Toda pantalla que arma renglones de una compra pasa el código por ahí.
const app = join(__dirname, '../../app')
for (const dir of ['pages', 'components', 'utils']) {
  for (const entry of readdirSync(join(app, dir), { recursive: true, encoding: 'utf8' })) {
    if (!/\.(vue|ts)$/.test(entry)) continue
    assert.doesNotMatch(readFileSync(join(app, dir, entry), 'utf8'), /code: \w+\.classification\?\.id/, `${dir}/${entry} usa catalogCode()`)
  }
}

console.log('catalog-code: ok')
