/**
 * Buscar un organismo por su nombre en el explorador muestra sus compras.
 *
 * El 01-01-2027 «intendencia de salto» tardaba de 5 a 7 s y salía sin total: sus 1.488 compras están
 * perdidas entre 2,2 M para quien recorre el índice de fecha. El índice del organismo contesta en 9 ms.
 *
 * Ese día también daban 500 un número de compra, un RUT y un número de procedimiento con el orden por
 * relevancia: su índice exacto reemplaza al de texto, que es el único que puntúa.
 *
 *   npx tsx tests/unit/organism-search.test.ts
 */
import assert from 'node:assert/strict'
import mongoose from 'mongoose'
import contractStats from '../../app/server/api/contracts/stats.get'
import listContracts, { buildContractFilters } from '../../app/server/api/contracts/index.get'
import { isTooLargeToTotal } from '../../app/server/utils/organism-search'
import { isQuoted, sanitizeSearch } from '../../app/server/utils/query'
import { ReleaseModel } from '../../shared/models/release'
import { organismsNamed } from '../../shared/organism-body'

const ORGANISMS = [
  { id: '93-1', name: 'Intendencia de Salto' },
  { id: '93-2', name: 'Junta Departamental de Salto' },
  { id: '11-1', name: 'Dirección General de Secretaría' },
  { id: '12-1', name: 'Dirección General de Secretaría' },
  { id: '11-3', name: 'Dirección Nacional de Cultura' },
  { id: '24-12', name: 'Ministerio de Salud Pública' },
  { id: '29-5', name: 'Hospital Maciel' },
  { id: '60-1', name: 'Administración Nacional de Combustible, Alcohol y Portland' },
  { id: '1-1', name: 'AGESIC' },
]
const ids = (phrase: string) => organismsNamed(phrase, ORGANISMS)?.ids ?? null

// El nombre entero de una oficina, sin importar tildes, mayúsculas ni comas.
assert.deepEqual(ids('INTENDENCIA DE SALTO'), ['93-1'])
assert.deepEqual(ids('administracion nacional de combustible alcohol y portland'), ['60-1'])
assert.deepEqual(ids('dirección general de secretaría'), ['11-1', '12-1'], 'un nombre compartido trae a todas')

// El nombre de un ministerio no está en ninguna de sus oficinas. Alcanza con su comienzo.
for (const phrase of ['Ministerio de Educación y Cultura', 'ministerio de educacion', 'ministerio de educación y']) {
  assert.deepEqual(ids(phrase), ['11-1', '11-3'], phrase)
}
assert.equal(organismsNamed('ministerio de educacion', ORGANISMS)!.name, 'Ministerio de Educación y Cultura')
assert.deepEqual(ids('ministerio de salud'), ['12-1', '24-12'], 'también la oficina que lleva ese nombre en otro inciso')

// Lo que no nombra a uno solo sigue por la búsqueda de palabras.
for (const phrase of ['', 'ministerio', 'ministerio de', 'salto', 'agesic', 'servicios de salud', 'educación pública', 'intendencia', 'intendencia de', 'obras en la intendencia de salto', 'guantes hospital maciel']) {
  assert.equal(ids(phrase), null, phrase)
}

// Las comillas piden el texto.
assert.ok(isQuoted('"intendencia de salto"') && isQuoted(' «intendencia de salto» '))
assert.ok(!isQuoted('intendencia de salto') && !isQuoted('caño 12"') && !isQuoted(undefined))
assert.equal(sanitizeSearch('"intendencia de salto"'), 'intendencia de salto')
assert.equal(buildContractFilters({ search: 'intendencia de salto' }).searchLiteral, false)
assert.equal(buildContractFilters({ search: '"intendencia de salto"' }).searchLiteral, true)
assert.equal(buildContractFilters({ search: 'intendencia de salto', buyerIds: '5-1' }).searchLiteral, true, 'dentro de otro organismo se busca el texto')

interface Stage { $match?: Record<string, unknown>, $addFields?: Record<string, unknown> }
const reads: Stage[][] = []
Object.assign(globalThis, { useStorage: () => ({ getItem: async () => null, setItem: async () => {} }) })

async function main(): Promise<void> {
  // La prueba no toca ninguna base: la conexión y las consultas son dobles.
  Object.defineProperty(mongoose.connection, 'readyState', { value: 1 })
  ReleaseModel.countDocuments = (async () => 50) as unknown as typeof ReleaseModel.countDocuments
  ReleaseModel.exists = (async () => ({ _id: 1 })) as unknown as typeof ReleaseModel.exists
  ReleaseModel.distinct = (() => ({ maxTimeMS: async () => ['ocds-yfs5dr-1'] })) as unknown as typeof ReleaseModel.distinct
  const rows = (pipeline: Stage[]) => {
    if (JSON.stringify(pipeline).startsWith('[{"$sort":{"buyer.id"')) return ORGANISMS.map(({ id, name }) => ({ _id: id, name }))
    reads.push(pipeline)
    return []
  }
  ReleaseModel.aggregate = ((pipeline: Stage[]) => {
    const answer = Promise.resolve(rows(pipeline))
    return Object.assign(answer, { option: () => answer })
  }) as unknown as typeof ReleaseModel.aggregate

  const list = async (query: string) => {
    reads.length = 0
    const answer = await (listContracts as unknown as (e: unknown) => Promise<{ data: { meta: { searchOrganism: unknown } } }>)(
      { path: `/api/contracts?${query}`, context: {}, node: { req: { headers: {} }, res: {} } })
    return { meta: answer.data.meta, pipeline: reads[0]!, sent: JSON.stringify(reads[0]) }
  }

  const named = await list('search=intendencia%20de%20salto&tag=award')
  assert.deepEqual(named.meta.searchOrganism, { name: 'Intendencia de Salto', ids: ['93-1'] })
  assert.match(named.sent, /"buyer\.id":\{"\$in":\["93-1"\]\}/)
  assert.ok(!named.sent.includes('$text') && !named.sent.includes('tender.title'), 'no queda ninguna búsqueda de texto')

  const quoted = await list('search=%22intendencia%20de%20salto%22')
  assert.equal(quoted.meta.searchOrganism, null)
  assert.match(quoted.sent, /tender\.title/)

  // Mongo rechaza `textScore` sin `$text`. Cada plan exacto lo saca.
  for (const search of ['intendencia de salto', '1397824', '211849160012', 'Licitación Pública 5/2021']) {
    const { sent } = await list(`search=${encodeURIComponent(search)}&sortBy=relevance`)
    assert.ok(!sent.includes('textScore'), search)
    assert.match(sent, /"\$sort":\{"date":-1\}/, search)
  }
  ReleaseModel.exists = (async () => null) as unknown as typeof ReleaseModel.exists
  assert.match((await list('search=tom%C3%B3grafo&sortBy=relevance')).sent, /textScore/, 'una palabra sigue por relevancia')

  // Un organismo que no se alcanza a sumar contesta enseguida que el total es desconocido.
  const totals = async (query: string, publications: number) => {
    reads.length = 0
    ReleaseModel.countDocuments = (async () => publications) as unknown as typeof ReleaseModel.countDocuments
    const answer = await (contractStats as unknown as (e: unknown) => Promise<{ data: { totalValue: number | null, count: number | null } }>)(
      { path: `/api/contracts/stats?${query}`, context: {}, node: { req: { headers: {} }, res: {} } })
    return { ...answer.data, sums: reads.filter(pipeline => JSON.stringify(pipeline).includes('"$facet"')).length }
  }
  const large = await totals('search=ministerio%20de%20salud&tag=award', 300_000)
  assert.deepEqual([large.totalValue, large.count, large.sums], [null, null, 0])
  assert.equal((await totals('search=intendencia%20de%20salto&tag=award', 9_000)).sums, 1)
  assert.equal((await totals('search=ministerio%20de%20salud&tag=award&year=2025', 300_000)).sums, 1, 'con un año sí entra')

  ReleaseModel.countDocuments = (async () => { throw Object.assign(new Error('operation exceeded time limit'), { code: 50 }) }) as unknown as typeof ReleaseModel.countDocuments
  assert.equal(await isTooLargeToTotal(['4-1']), true, 'si Mongo no llega a contar, no se intenta sumar')

  console.log('organism-search.test OK')
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
