/**
 * Los totales leídos a mano en la resolución. Sin base ni red.
 * Run: npx tsx tests/unit/hand-read-totals.test.ts
 */
import assert from 'node:assert/strict'
import { HAND_READ_TOTALS, RENEWALS, handReadTotal } from '../../src/jobs/lib/hand-read-totals'

const release = (id: string, currency: string, amount: number) => ({ id, amount: { totalAmounts: { [currency]: amount } } })

assert.deepEqual(handReadTotal(release('adjudicacion-726947', 'UYU', 1026858208.8)), {
  amount: 1680736.8, currency: 'UYU', url: 'https://www.comprasestatales.gub.uy/Resoluciones/acta_726947.pdf',
  reason: 'stated-in-resolution', feedTotal: 1026858208.8,
})
// Una renovación anual que repite los 180 meses del contrato cuenta 12.
assert.deepEqual(handReadTotal(release('adjudicacion-1304291', 'USD', 51054492.6)), {
  amount: 3403632.84, currency: 'USD', url: 'https://www.comprasestatales.gub.uy/consultas/detalle/id/332574',
  reason: 'renewal-repeats-contract', feedTotal: 51054492.6,
})
// Dos monedas en la misma compra: se compara la parte en la moneda del total oficial.
assert.deepEqual(handReadTotal({ id: 'adjudicacion-5484', amount: { totalAmounts: { UYU: 1499104950, USD: 53159750 } } }), {
  amount: 205250, currency: 'USD', url: 'https://www.comprasestatales.gub.uy/consultas/detalle/id/5484',
  reason: 'lumpsum-in-unit-price', feedTotal: 53159750,
})
assert.equal(handReadTotal(release('adjudicacion-1304291', 'USD', 3403632.84)), null)
assert.equal(RENEWALS.size, 13)
// El contrato original y las renovaciones de 12 meses se quedan como están.
for (const id of ['332574', '699635', '328427', '696654', '231087']) assert.ok(!RENEWALS.has(`adjudicacion-${id}`), id)
// El feed corrigió el total o la moneda: la lectura a mano deja de valer.
assert.equal(handReadTotal(release('adjudicacion-726947', 'UYU', 1680736.8)), null)
assert.equal(handReadTotal(release('adjudicacion-726947', 'USD', 1026858208.8)), null)
assert.equal(handReadTotal(release('adjudicacion-1', 'UYU', 1026858208.8)), null)

for (const [id, row] of Object.entries(HAND_READ_TOTALS)) {
  const purchase = id.replace('adjudicacion-', '')
  if (!row.document) continue
  assert.match(row.document, new RegExp(`^(acta|reiter)_${purchase}\\.(pdf|docx?|zip)$`, 'i'), id)
  // Menos de la mitad del total del feed: por debajo de eso no es un error de carga evidente.
  assert.ok(row.total > 0 && row.feedTotal / row.total > 2, id)
}

console.log('✅ hand-read-totals')
