/**
 * La edición diaria cuenta las adjudicaciones del día anterior.
 *
 * El trabajo corre a las 08:30. Medía el día en curso: 100 de 129 ediciones publicaron «$ 0
 * adjudicado en el día», y el correo prometía «lo más grande que se adjudicó ayer».
 */
import assert from 'node:assert/strict'

import { dayBefore, renderDailyMail } from '../../shared/newsletter/daily'
import { expenseWindow, toExpenses } from '../../src/jobs/lib/top-expenses'

assert.equal(dayBefore('2026-12-24'), '2026-12-23')
assert.equal(dayBefore('2027-01-01'), '2026-12-31')

// El registro escribe la hora de Uruguay con `Z`: el día 23 va de 00:00Z a 00:00Z, no de 03:00Z.
const window = expenseWindow(new Date('2026-12-23T03:00:00Z'), new Date('2026-12-24T03:00:00Z'))
assert.equal(window.date.$gte.toISOString(), '2026-12-23T00:00:00.000Z')
assert.equal(window.date.$lt.toISOString(), '2026-12-24T00:00:00.000Z')

const award = { id: 'adjudicacion-1', ocid: 'ocds-1', date: new Date('2026-12-23T10:00:00Z'), amount: { primaryAmount: 5000 } }
const [expense] = toExpenses([{
  ...award,
  tender: { title: 'Licitación 1' },
  awards: [{ suppliers: [{ name: 'A' }, { name: ' A ' }, { name: 'B' }] }],
}])
assert.equal(expense?.title, 'Licitación 1')
assert.deepEqual(expense?.supplierNames, ['A', 'B'])
assert.equal(toExpenses([{ ...award, id: undefined }]).length, 0, 'sin id no hay ficha a la que enlazar')

const mail = (newAnomalies: number, releaseId?: string) => renderDailyMail({
  title: 'Nota',
  excerpt: 'Bajada',
  slug: 'diario-2026-12-24',
  dayKey: '2026-12-24',
  periodStart: new Date('2026-12-24T03:00:00Z'),
  notes: [],
  topExpenses: [{ rank: 1, releaseId, ocid: 'ocds-1', title: 'Compra <1>', supplierNames: [], amountUyu: 5000 }],
  newAnomalies,
  eligibleExpenseCount: 1,
  totalAmountUyu: 5000,
}, { appBaseUrl: 'https://ejemplo.uy/', unsubscribeToken: 't' })

assert.match(mail(1, 'adjudicacion-1').html, /href="https:\/\/ejemplo\.uy\/contracts\/adjudicacion-1"[^>]*>Compra &lt;1&gt;<\/a>/)
assert.doesNotMatch(mail(1).html, /\/contracts\//)
assert.match(mail(1).text, /\b1 señal de precio nueva en/)
assert.match(mail(42).text, /42 señales de precio nuevas en/)
assert.match(mail(0).text, /Ninguna señal de precio nueva/)

console.log('PASS daily-newsletter')
