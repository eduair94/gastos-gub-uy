/**
 * Mide las consultas de /api/prensa con 100.000 titulares: más de un año al ritmo de diciembre de 2026.
 * Vacía y llena `press_items`, así que sólo corre contra una base local.
 *
 *   MONGODB_URI=mongodb://127.0.0.1:27017/press_perf npx tsx tests/performance/test-press-query.ts
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { connectToDatabase, disconnectFromDatabase } from '../../shared/connection/database'
import { mongoUri } from '../../shared/config'
import { PressItemModel } from '../../shared/models'
import { OUTLETS } from '../../shared/press/outlets'
import { parseFeed } from '../../shared/press/parse'
import { pressFilter } from '../../shared/press/query'
import { terms } from '../../shared/press/text'

const ROWS = 100_000
const MAX_MS = 500

if (!/^mongodb:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(mongoUri)) {
  console.error('Esta medición vacía `press_items`: sólo corre contra una base local.')
  process.exit(1)
}

/** Las palabras de los feeds de prueba. Son pocas, así que cada una cae en miles de filas: es un caso peor que el real. */
function vocabulary(): string[] {
  const now = new Date('2026-12-31T15:00:00Z')
  const words: string[] = []
  for (const outlet of OUTLETS) {
    let body: string
    try {
      body = readFileSync(join(__dirname, '../fixtures/press', `${outlet.id}.${outlet.format === 'presidencia' ? 'html' : 'xml'}`), 'utf8')
    } catch {
      continue
    }
    for (const note of parseFeed(body, outlet, now)) words.push(...note.title.split(/\s+/))
  }
  assert.ok(words.length > 100, `pocas palabras en los feeds de prueba: ${words.length}`)
  return words
}

let seed = 7
const random = () => {
  seed = (seed * 1103515245 + 12345) % 2147483648
  return seed / 2147483648
}

async function main(): Promise<void> {
  await connectToDatabase()
  const words = vocabulary()
  const end = Date.parse('2026-12-31T15:00:00Z')
  const minute = 60_000
  await PressItemModel.collection.deleteMany({})
  for (let start = 0; start < ROWS; start += 5000) {
    await PressItemModel.collection.insertMany(Array.from({ length: 5000 }, (_, k) => {
      const i = start + k
      const outlet = OUTLETS[Math.floor(random() * OUTLETS.length)]!
      const title = Array.from({ length: 12 }, () => words[Math.floor(random() * words.length)]).join(' ')
      const publishedAt = new Date(end - i * 6 * minute)
      return {
        outletId: outlet.id, sourceType: outlet.type, title, url: `https://example.test/${i}`, section: null,
        publishedAt, firstSeenAt: publishedAt, political: random() < 0.08, terms: terms(title),
      }
    }) as never[])
  }

  const cases: [string, Record<string, string>, number][] = [
    ['sin filtro', {}, 1],
    ['sin filtro, página 500', {}, 500],
    ['una palabra común', { q: 'gobierno' }, 1],
    ['dos palabras', { q: 'gobierno proyecto' }, 1],
    ['una palabra que no está', { q: 'xilofonista' }, 1],
    ['cuatro palabras', { q: 'gobierno ministro proyecto ley' }, 1],
    ['un medio', { medio: 'el-pais' }, 1],
    ['política', { politica: '1' }, 1],
    ['todo junto', { q: 'gobierno', medio: 'el-pais,la-diaria', politica: '1', desde: '2026-06-01', hasta: '2026-12-31' }, 1],
  ]
  let slow = 0
  for (const [name, query, page] of cases) {
    const filter = pressFilter(query)
    const times: number[] = []
    let total = 0
    for (let run = 0; run < 5; run++) {
      const started = performance.now()
      const [, count] = await Promise.all([
        PressItemModel.find(filter).sort({ publishedAt: -1, _id: -1 }).skip((page - 1) * 60).limit(60).lean(),
        PressItemModel.countDocuments(filter),
      ])
      times.push(performance.now() - started)
      total = count
    }
    const worst = Math.max(...times)
    if (worst > MAX_MS) slow++
    console.log(`${worst > MAX_MS ? 'LENTA' : 'ok   '} ${worst.toFixed(0).padStart(5)} ms peor de 5 · ${String(total).padStart(6)} filas · ${name}`)
  }
  await disconnectFromDatabase()
  assert.equal(slow, 0, `${slow} consultas pasaron de ${MAX_MS} ms`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
