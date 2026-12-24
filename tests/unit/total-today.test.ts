/** El total en pesos de hoy suma todas las monedas de la compra, o no se muestra. */
import assert from 'node:assert/strict'
import { totalTodayUyu } from '../../shared/utils/real-value'

const table = { byMonth: { '2025-07': { usd: 40, ui: 6 } }, latestUi: 6.6 }
const date = '2025-07-24T00:00:00.000Z'

// La compra i472535: pesos y dólares. Mostraba sólo la parte en pesos.
assert.equal(Math.round(totalTodayUyu({ UYU: 217120, USD: 44532 }, date, table)!), Math.round((217120 + 44532 * 40) * 1.1))
assert.equal(Math.round(totalTodayUyu({ UYU: 100 }, date, table)!), 110)
assert.equal(Math.round(totalTodayUyu({ USD: 10 }, date, table)!), 440)
// Una moneda sin cotización anula el total: una suma parcial miente.
assert.equal(totalTodayUyu({ UYU: 100, EUR: 5 }, date, table), null)
assert.equal(Math.round(totalTodayUyu({ UYU: 100, EUR: 0 }, date, table)!), 110, 'una moneda en cero no estorba')
for (const none of [undefined, null, {}, { UYU: 0 }]) assert.equal(totalTodayUyu(none, date, table), null)
assert.equal(totalTodayUyu({ UYU: 100 }, undefined, table), null)

console.log('total-today.test OK')
