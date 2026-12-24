// «Hoy» en /analytics/agenda es el día en curso, no el último día con datos.
// Run: npx tsx tests/unit/registry-days.test.ts
import assert from 'node:assert/strict'
import { registrySince, registryToday, summariseRegistryDays } from '../../shared/utils/registry-days'

const row = (day: string, count: number) => ({ day, count, uyu: count * 10 })

// Domingo 20-12-2026, 01:30 UTC del lunes: en Uruguay todavía es domingo.
const sunday = new Date('2026-12-21T01:30:00Z')
assert.equal(registryToday(sunday), '2026-12-20')
assert.equal(registrySince(14, sunday).toISOString(), '2026-12-07T00:00:00.000Z', 'días enteros')

const weekend = summariseRegistryDays([row('2026-12-18', 415), row('2026-12-17', 412), row('2026-12-12', 8)], 14, sunday)
assert.deepEqual(weekend.today, { day: '2026-12-20', count: 0, uyu: 0 }, 'el viernes no es hoy')
assert.equal(weekend.series.length, 14)
assert.equal(weekend.series[2]!.day, '2026-12-18')
assert.deepEqual(weekend.workday, { average: 414, min: 412, max: 415, restMax: 8 })

// Un jueves a media mañana: el día en curso no baja el promedio.
const thursday = new Date('2026-12-24T14:00:00Z')
const partial = summariseRegistryDays([row('2026-12-24', 120), row('2026-12-23', 405), row('2026-12-22', 350)], 14, thursday)
assert.equal(partial.today.count, 120)
assert.deepEqual(partial.workday, { average: 378, min: 350, max: 405, restMax: 0 })

assert.equal(summariseRegistryDays([], 14, thursday).workday, null)
console.log('registry-days: ok')
