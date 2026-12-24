/**
 * «Atrasado» sólo cuando pasó la fecha esperada, que es el centro de la ventana.
 * Run: npx tsx tests/unit/forecast-window-state.test.ts
 */
import assert from 'node:assert/strict'
import { effectiveWindow } from '../../shared/forecast/window-display'
import { expectedWindow } from '../../shared/forecast/recurrence'

const now = '2026-12-24T12:00:00Z'
const state = (a: string, b: string) => effectiveWindow(a, b, now).state

assert.equal(state('2027-01-10', '2027-03-10'), 'upcoming')
// Empezó en octubre y su centro es abril: la ventana está abierta, no atrasada.
assert.equal(state('2026-10-01', '2027-10-01'), 'open')
assert.equal(state('2026-06-18', '2027-06-13'), 'overdue')
assert.equal(state('2026-01-01', '2026-02-01'), 'overdue')
assert.equal(state('sin fecha', '2027-01-01'), 'upcoming')

// La ventana mostrada nunca empieza antes de hoy.
assert.equal(effectiveWindow('2026-10-01', '2027-10-01', now).start.toISOString(), '2026-12-24T12:00:00.000Z')

// El centro de la ventana ES la fecha esperada: la regla se apoya en eso.
const w = expectedWindow(new Date('2025-11-07T00:00:00Z'), 400, 0.3)
assert.equal((w.start.getTime() + w.end.getTime()) / 2, new Date('2025-11-07T00:00:00Z').getTime() + 400 * 86_400_000)

console.log('forecast-window-state: OK')
