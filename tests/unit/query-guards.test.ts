/**
 * Los parámetros de la API que llegan mal formados.
 *
 * El 24-12-2026 `/api/contracts?sortBy=constructor` tardaba 11 s y `/api/suppliers?page=-1` daba 500.
 * `/api/suppliers?limit=99999` devolvía el directorio entero en un pedido.
 */
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { choiceParam, flagParam, numberParam, ownValue, toInt } from '../../app/server/utils/query'
import { buildContractFilters } from '../../app/server/api/contracts/index.get'
import { buildProcurementFilter } from '../../app/server/utils/procurement-contacts'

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

// Un filtro numérico inválido contesta 400. Ignorarlo devolvía el total del corpus con un 200.
for (const absent of [undefined, null, '', ' ']) assert.equal(numberParam({ year: absent }, 'year'), null)
assert.equal(numberParam({ year: '2025' }, 'year'), 2025)
assert.equal(numberParam({ amountFrom: '-1.5' }, 'amountFrom'), -1.5)
assert.equal(numberParam({ minItems: 0 }, 'minItems'), 0)
const isBadRequest = (error: unknown) => (error as { statusCode?: number }).statusCode === 400
for (const bad of ['abc', '1.000.000', '2020,2021', 'NaN', 'Infinity', ['2020', '2021'], ['2020'], { a: 1 }]) {
  assert.throws(() => numberParam({ year: bad }, 'year'), isBadRequest, `«${JSON.stringify(bad)}» no es un número`)
}
for (const name of ['year', 'yearFrom', 'yearTo', 'amountFrom', 'amountTo', 'minItems']) {
  assert.throws(() => buildContractFilters({ [name]: 'abc' }), isBadRequest, name)
}
assert.throws(() => buildProcurementFilter({ minLlamados: 'abc' }), isBadRequest)

// Un filtro de valores fijos, igual: `ai=zzz` devolvía todas las alertas.
const VIEWS = ['scored', 'unscored'] as const
for (const absent of [undefined, null, '']) assert.equal(choiceParam({ ai: absent }, 'ai', VIEWS), null)
assert.equal(choiceParam({ ai: 'scored' }, 'ai', VIEWS), 'scored')
for (const bad of ['zzz', 'toString', ['scored'], { $ne: null }]) {
  assert.throws(() => choiceParam({ ai: bad }, 'ai', VIEWS), isBadRequest, `«${JSON.stringify(bad)}» no es una vista`)
}
for (const on of [true, 'true', '1']) assert.equal(flagParam({ f: on }, 'f'), true)
for (const off of [undefined, '', false, 'false', '0']) assert.equal(flagParam({ f: off }, 'f'), false)
for (const name of ['hasAmount', 'hasReiteracion']) {
  assert.throws(() => buildContractFilters({ [name]: 'zzz' }), isBadRequest, name)
}

// Ningún handler le pasa a Mongo un `limit` o un `page` sin tope.
const API = join(__dirname, '../../app/server/api')
const raw = readdirSync(API, { recursive: true, encoding: 'utf8' })
  .filter(f => f.endsWith('.ts'))
  .filter(f => /\.(limit|skip)\(Number\(|parseInt\(query\.(page|limit)/.test(readFileSync(join(API, f), 'utf8')))
assert.deepEqual(raw, [], 'page y limit pasan por toInt')

// Ningún handler lee un filtro numérico con `Number()`: NaN se descartaba en silencio.
const PAGING = new Set(['page', 'limit', 'skip', 'perPage'])
const loose = readdirSync(API, { recursive: true, encoding: 'utf8' }).filter(f => f.endsWith('.ts')).flatMap((f) => {
  const source = readFileSync(join(API, f), 'utf8')
  const taken = [...source.matchAll(/const \{([^}]*)\} = (?:query|q|getQuery\(event\))\b/g)]
    .flatMap(m => m[1]!.split(',').map(part => part.split(/[=:]/)[0]!.trim()))
  const read = [...source.matchAll(/\b(?:Number|parseInt|parseFloat)\((?:String\()?(?:(?:query|q)\.)(\w+)/g)].map(m => m[1]!)
  const loosely = taken.filter(name => name && new RegExp(`\\b(?:Number|parseInt|parseFloat)\\(${name}\\b`).test(source))
  return [...read, ...loosely].filter(name => !PAGING.has(name)).map(name => `${f}: ${name}`)
})
assert.deepEqual(loose, [], 'los filtros numéricos pasan por numberParam')

console.log('query-guards: OK')
