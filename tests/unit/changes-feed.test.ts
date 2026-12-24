/**
 * Quien sondea un feed ve cada fila nueva una vez. Sin DB ni red. Correr:
 *   npx tsx tests/unit/changes-feed.test.ts
 *
 * QUÉ PROTEGE. Hasta el 24-12-2026 `since` daba las filas ANTERIORES al cursor.
 */
import assert from 'node:assert/strict'
import { Types } from 'mongoose'
import { changesPage, changesRange } from '../../app/server/utils/changes-feed'
import { parseSince } from '../../app/server/utils/cursor'

type Clock = '_id' | 'firstSeenAt'
interface Row extends Record<string, unknown> { _id: Types.ObjectId, firstSeenAt: Date }

const NOW = Date.UTC(2026, 11, 24, 12)
const HOUR = 3_600_000
let serial = 0
const row = (t: number): Row => ({
  _id: new Types.ObjectId(Math.floor(t / 1000).toString(16).padStart(8, '0') + (++serial).toString(16).padStart(16, '0')),
  firstSeenAt: new Date(t),
})

/** Lo mínimo de Mongo que usa `changesRange`: `$and`, `$or`, igualdad y comparaciones. */
const order = (v: unknown) => v instanceof Date ? v.getTime() : String(v)
function matches(doc: Row, filter: Record<string, any>): boolean {
  return Object.entries(filter).every(([key, want]) => {
    if (key === '$and') return want.every((f: Record<string, unknown>) => matches(doc, f))
    if (key === '$or') return want.some((f: Record<string, unknown>) => matches(doc, f))
    const have = order(doc[key])
    if (want instanceof Date || want instanceof Types.ObjectId) return have === order(want)
    const compare: Record<string, (a: any, b: any) => boolean> = {
      $gt: (a, b) => a > b, $gte: (a, b) => a >= b, $lt: (a, b) => a < b, $lte: (a, b) => a <= b,
    }
    return Object.entries(want).every(([op, limit]) => compare[op]!(have, order(limit)))
  })
}

function poll(clock: Clock, store: Row[], raw: string | undefined, until: number, limit = 2) {
  const since = parseSince(raw)
  const sign = since ? 1 : -1
  const rows = store.filter(r => matches(r, changesRange(clock, since, until)))
    .sort((a, b) => sign * ((a.firstSeenAt.getTime() - b.firstSeenAt.getTime()) || (String(a._id) < String(b._id) ? -1 : 1)))
    .slice(0, limit)
  return changesPage({ clock, rows, since, until, limit })
}

for (const clock of ['_id', 'firstSeenAt'] as const) {
  // Tres filas comparten instante: el corte de página cae en el medio.
  const store = [row(NOW - 5 * HOUR), row(NOW - 4 * HOUR), row(NOW - 4 * HOUR), row(NOW - 4 * HOUR), row(NOW - 3 * HOUR)]
  const start = poll(clock, store, undefined, NOW)
  assert.deepEqual(start.data.map(r => r._id), [store[4]!._id, store[3]!._id], 'sin `since`: lo más nuevo primero')
  assert.equal(start.hasMore, false)

  const quiet = poll(clock, store, start.nextCursor, NOW)
  assert.deepEqual([quiet.data.length, quiet.nextCursor], [0, start.nextCursor], 'sin novedades el cursor queda quieto')

  store.push(row(NOW + HOUR), row(NOW + 2 * HOUR), row(NOW + 2 * HOUR))
  const first = poll(clock, store, quiet.nextCursor, NOW + 3 * HOUR)
  assert.deepEqual(first.data.map(r => r._id), [store[6]!._id, store[5]!._id])
  assert.equal(first.hasMore, true)
  const second = poll(clock, store, first.nextCursor, NOW + 3 * HOUR)
  assert.deepEqual(second.data.map(r => r._id), [store[7]!._id], 'ni salta ni repite')

  // Desde una fecha se recorre todo, una vez cada fila.
  const seen: string[] = []
  let since = '2026-12-24T07:00:00Z'
  for (let page = poll(clock, store, since, NOW + 3 * HOUR); page.data.length; page = poll(clock, store, since, NOW + 3 * HOUR)) {
    seen.push(...page.data.map(r => String(r._id)))
    since = page.nextCursor
  }
  assert.equal(seen.length, store.length)
  assert.equal(new Set(seen).size, store.length)

  // Lo que un job todavía está escribiendo espera al sondeo siguiente.
  assert.equal(poll(clock, [row(NOW)], '2026-12-01', NOW - HOUR).data.length, 0)

  // Un filtro sin ninguna fila igual da desde dónde seguir.
  const empty = poll(clock, [], undefined, NOW)
  assert.equal(poll(clock, [row(NOW + HOUR)], empty.nextCursor, NOW + 2 * HOUR).data.length, 1)
}

console.log('changes-feed.test OK')
