/**
 * Los parámetros de la API que llegan mal formados.
 *
 * El 24-12-2026 `/api/contracts?sortBy=constructor` tardaba 11 s y `/api/suppliers?page=-1` daba 500.
 * `/api/suppliers?limit=99999` devolvía el directorio entero en un pedido.
 */
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ownValue, toInt } from '../../app/server/utils/query'

const SORTS = { date: 'date' }
assert.equal(ownValue(SORTS, 'date'), 'date')
for (const key of ['constructor', '__proto__', 'toString', 'zzz', '', undefined, null, ['date']]) {
  assert.equal(ownValue(SORTS, key), undefined, `«${String(key)}» no es un orden`)
}

assert.equal(toInt('', 20, 1, 100), 20, 'un valor vacío es el valor por defecto')
assert.equal(toInt('-1', 1, 1, 100), 1)
assert.equal(toInt('99999', 20, 1, 100), 100)
assert.equal(toInt('1.5', 1, 1, 100), 1)
assert.equal(toInt(['1', '2'], 20, 1, 100), 20)

// Ningún handler le pasa a Mongo un `limit` o un `page` sin tope.
const API = join(__dirname, '../../app/server/api')
const raw = readdirSync(API, { recursive: true, encoding: 'utf8' })
  .filter(f => f.endsWith('.ts'))
  .filter(f => /\.(limit|skip)\(Number\(|parseInt\(query\.(page|limit)/.test(readFileSync(join(API, f), 'utf8')))
assert.deepEqual(raw, [], 'page y limit pasan por toInt')

console.log('query-guards: OK')
