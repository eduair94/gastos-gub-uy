/**
 * `/api/search` busca contratos por el índice de texto primero y por fragmento después.
 * El 20-12-2026 «laguzzi» daba 500 en 5,4 s. El 24-12-2026 toda palabra rara seguía tardando más
 * de 5 s, porque la regex sin ancla iba primera.
 * La prueba simula la consulta: no necesita Mongo.
 */
import assert from 'node:assert/strict'
import { isTimeLimitError, ocidFilter, searchContracts, SUBSTRING_BUDGET_MS, substringFilter, WORD_BUDGET_MS, wordFilter } from '../../app/server/utils/search-contracts'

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
  const fields = ['tender.title', 'tender.description', 'buyer.name', 'ocid', 'awards.suppliers.name']
  assert.deepEqual(sub.$or.flatMap(Object.keys), fields)
  const titleRegex = sub.$or[0]!['tender.title']!.$regex
  assert.ok(titleRegex.test('Obra A+B (C)'))
  assert.equal(titleRegex.test('aab c'), false)
  const word = wordFilter('ñandú grande') as { $text: { $search: string, $diacriticSensitive: boolean }, $or: object[] }
  assert.equal(word.$text.$search, 'grande')
  assert.equal(word.$text.$diacriticSensitive, false)
  assert.deepEqual(word.$or.flatMap(Object.keys), fields)

  const calls: { filter: Record<string, unknown>, budget: number }[] = []
  const record = (filter: Record<string, unknown>, budget: number) => { calls.push({ filter, budget }) }
  // El nombre del proveedor sólo aparece en la adjudicación. El índice ya encontró la compra.
  for (const name of ['LAGUZZI', 'REPLAST']) {
    const result = await searchContracts(name.toLowerCase(), async (filter, ms) => {
      record(filter, ms)
      if (!('$text' in filter)) throw timeLimit
      const conditions = filter.$or as Record<string, { $regex: RegExp }>[]
      return conditions.some(c => c['awards.suppliers.name']?.$regex.test(`TORNERÍA ${name} S.A.`))
        ? [{ id: 'adjudicacion' }]
        : []
    })
    assert.deepEqual(result, { hits: [{ id: 'adjudicacion' }], match: 'word' })
    assert.equal(calls.length, 1)
    calls.length = 0
  }

  // 1. El índice responde: la regex sin ancla no corre.
  let out = await searchContracts('relojes', async (f, ms) => { record(f, ms); return [{ id: 'a' }] })
  assert.deepEqual(out, { hits: [{ id: 'a' }], match: 'word' })
  assert.equal(calls.length, 1)
  assert.ok('$text' in calls[0]!.filter)
  assert.equal(calls[0]!.budget, WORD_BUDGET_MS)

  // 2. Ninguna palabra entera coincide: el fragmento sí, con su tope corto.
  calls.length = 0
  out = await searchContracts('ambulan', async (f, ms) => {
    record(f, ms)
    return '$text' in f ? [] : [{ id: 'b' }]
  })
  assert.deepEqual(out, { hits: [{ id: 'b' }], match: 'substring' })
  assert.equal(calls.length, 2)
  assert.equal('$text' in calls[1]!.filter, false)
  assert.equal(calls[1]!.budget, SUBSTRING_BUDGET_MS)

  // 3. La regex recorre todo y no encuentra: la lista vacía es una respuesta, no un corte.
  out = await searchContracts('zzzqqq', async () => [])
  assert.deepEqual(out, { hits: [], match: 'substring' })

  // 4. La regex corta por tiempo: lista vacía, sin error, y avisa que no terminó.
  out = await searchContracts('pfizer', async (f) => {
    if (!('$text' in f)) throw timeLimit
    return []
  })
  assert.deepEqual(out, { hits: [], match: 'timeout' })

  // 5. Corta el índice y la regex responde.
  out = await searchContracts('servicio', async (f) => {
    if ('$text' in f) throw timeLimit
    return [{ id: 'c' }]
  })
  assert.deepEqual(out, { hits: [{ id: 'c' }], match: 'substring' })

  // La frase corrida no está en ninguna compra: valen sus palabras por separado. «tomografo asse» daba 0.
  calls.length = 0
  out = await searchContracts('guantes maciel', async (f, ms) => {
    record(f, ms)
    return '$and' in f ? [{ id: 'd' }] : []
  })
  assert.deepEqual(out, { hits: [{ id: 'd' }], match: 'word' })
  assert.equal(calls.length, 2)

  // 6. Otro error sube tal cual: el handler lo convierte en 500.
  await assert.rejects(searchContracts('x y', async () => { throw new Error('connection refused') }), /connection refused/)
  await assert.rejects(searchContracts('x y', async (f) => {
    if ('$text' in f) return []
    throw new Error('connection refused')
  }), /connection refused/)

  // 7. Un OCID completo va por su índice. Un fragmento de OCID, no.
  assert.deepEqual(ocidFilter(' OCDS-yfs5dr-1154329 '), { ocid: 'ocds-yfs5dr-1154329' })
  assert.equal(ocidFilter('1154329'), null)
  assert.equal(ocidFilter('ocds'), null)
  calls.length = 0
  out = await searchContracts('ocds-yfs5dr-1154329', async (f, ms) => { record(f, ms); return [{ id: 'd' }] })
  assert.deepEqual(out, { hits: [{ id: 'd' }], match: 'word' })
  assert.deepEqual(calls[0]!.filter, { ocid: 'ocds-yfs5dr-1154329' })

  console.log('search-contracts.test OK')
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
