/**
 * Los totales leídos a mano en la resolución. Sin base ni red.
 * Run: npx tsx tests/unit/hand-read-totals.test.ts
 */
import assert from 'node:assert/strict'
import { HAND_READ_TOTALS, handReadTotal } from '../../src/jobs/lib/hand-read-totals'

const release = (id: string, currency: string, amount: number) => ({ id, amount: { totalAmounts: { [currency]: amount } } })

assert.deepEqual(handReadTotal(release('adjudicacion-726947', 'UYU', 1026858208.8)), {
  amount: 1680736.8, currency: 'UYU', url: 'https://www.comprasestatales.gub.uy/Resoluciones/acta_726947.pdf',
})
// El feed corrigió el total o la moneda: la lectura a mano deja de valer.
assert.equal(handReadTotal(release('adjudicacion-726947', 'UYU', 1680736.8)), null)
assert.equal(handReadTotal(release('adjudicacion-726947', 'USD', 1026858208.8)), null)
assert.equal(handReadTotal(release('adjudicacion-1', 'UYU', 1026858208.8)), null)

for (const [id, row] of Object.entries(HAND_READ_TOTALS)) {
  const purchase = id.replace('adjudicacion-', '')
  assert.match(row.document, new RegExp(`^(acta|reiter)_${purchase}\\.(pdf|docx?)$`, 'i'), id)
  // Menos de la mitad del total del feed: por debajo de eso no es un error de carga evidente.
  assert.ok(row.total > 0 && row.feedTotal / row.total > 2, id)
}

console.log('✅ hand-read-totals')
