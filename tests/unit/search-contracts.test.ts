/**
 * `/api/search` ya no devuelve 500 cuando la regex de contratos llega al tope de tiempo de Mongo.
 * El 20-12-2026 «laguzzi» daba 500 en 5,4 s y tiraba también a los proveedores que sí aparecían.
 * La prueba simula la consulta: no necesita Mongo.
 */
import assert from 'node:assert/strict'
import { isTimeLimitError, searchContracts, substringFilter, wordFilter } from '../../app/server/utils/search-contracts'

const timeLimit = Object.assign(new Error('Executor error during find command :: caused by :: operation exceeded time limit'), { code: 50, codeName: 'MaxTimeMSExpired' })

async function main(): Promise<void> {
  // Reconoce el corte por tiempo por código, por nombre y por mensaje. Nada más.
  assert.equal(isTimeLimitError(timeLimit), true)
  assert.equal(isTimeLimitError({ codeName: 'MaxTimeMSExpired' }), true)
  assert.equal(isTimeLimitError(new Error('operation exceeded time limit')), true)
  assert.equal(isTimeLimitError(new Error('connection refused')), false)
  assert.equal(isTimeLimitError(null), false)

  // Los filtros: la regex escapa la entrada; el respaldo usa la palabra más larga en el índice.
  const sub = substringFilter('a+b (c)') as { $or: Record<string, { $regex: RegExp }>[] }
  assert.equal(sub.$or.length, 4)
  const titleRegex = sub.$or[0]!['tender.title']!.$regex
  assert.ok(titleRegex.test('Obra A+B (C)'))
  assert.equal(titleRegex.test('aab c'), false)
  const word = wordFilter('ñandú grande') as { $text: { $search: string, $diacriticSensitive: boolean }, $or: unknown[] }
  assert.equal(word.$text.$search, 'grande')
  assert.equal(word.$text.$diacriticSensitive, false)
  assert.equal(word.$or.length, 4)

  // 1. La regex responde: no hay respaldo.
  const calls: Record<string, unknown>[] = []
  let out = await searchContracts('relojes', async (f) => { calls.push(f); return [{ id: 'a' }] })
  assert.deepEqual(out, { hits: [{ id: 'a' }], match: 'substring' })
  assert.equal(calls.length, 1)

  // 2. La regex corta por tiempo: el respaldo por índice de texto responde.
  calls.length = 0
  out = await searchContracts('laguzzi', async (f) => {
    calls.push(f)
    if (!('$text' in f)) throw timeLimit
    return [{ id: 'b' }]
  })
  assert.deepEqual(out, { hits: [{ id: 'b' }], match: 'word' })
  assert.equal(calls.length, 2)
  assert.ok('$text' in calls[1]!)

  // 3. Cortan las dos: lista vacía, sin error, para que proveedores y organismos salgan igual.
  out = await searchContracts('laguzzi', async () => { throw timeLimit })
  assert.deepEqual(out, { hits: [], match: 'timeout' })

  // 4. Otro error sube tal cual: el handler lo convierte en 500.
  await assert.rejects(searchContracts('x y', async () => { throw new Error('connection refused') }), /connection refused/)
  await assert.rejects(searchContracts('x y', async (f) => {
    if (!('$text' in f)) throw timeLimit
    throw new Error('text index required')
  }), /text index required/)

  console.log('search-contracts.test OK')
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
