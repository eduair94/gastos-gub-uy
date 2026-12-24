/**
 * La moneda que el feed deja vacía: dólar billete y dólar promedio.
 * Run: npx tsx tests/unit/feed-currency.test.ts
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fillMissingCurrency, missingCurrencyIsUsd } from '../../shared/utils/feed-currency'
import { calculateTotalAmounts } from '../../src/utils/amount-calculator'

const line = (amount: number, currency: string | null | undefined, quantity = 1) =>
  ({ quantity, unit: { value: { amount, currency } } })

assert.equal(missingCurrencyIsUsd('2012-12-31T23:59:00Z'), false, 'antes de 2013 hay otras monedas')
assert.equal(missingCurrencyIsUsd('2013-01-01T00:00:00Z'), true)
assert.equal(missingCurrencyIsUsd(null), false)
assert.equal(missingCurrencyIsUsd('sin fecha'), false)

// El caso real: ANP, dragado, 0,5 × U$S B 10.050.000 más un renglón en pesos.
const awards = [{ items: [line(10_050_000, null, 0.5), line(100, 'UYU'), line(0, null), line(7, 'EUR')] }]
assert.deepEqual(fillMissingCurrency(awards, '2025-01-22T11:50:00Z'), ['0.0'], 'sólo completa el precio sin moneda')
assert.deepEqual(awards[0]!.items.map(i => i.unit.value.currency), ['USD', 'UYU', null, 'EUR'])
assert.deepEqual(fillMissingCurrency(awards, '2025-01-22T11:50:00Z'), [], 'es idempotente')

const totals = calculateTotalAmounts(awards).totalAmounts
assert.equal(totals.USD, 5_025_000)
assert.equal(totals.UYU, 100)

const old = [{ items: [line(500, undefined)] }]
assert.deepEqual(fillMissingCurrency(old, '2005-06-01T00:00:00Z'), [])
assert.equal(old[0]!.items[0]!.unit.value.currency, undefined, 'la moneda desconocida queda desconocida')
assert.deepEqual(fillMissingCurrency(null, '2025-01-01'), [])

// Todo cargador completa la moneda ANTES de calcular el total.
for (const file of ['src/uploaders/release-uploader.ts', 'src/uploaders/release-uploader-new.ts']) {
  const source = readFileSync(file, 'utf8')
  const calls = source.split('calculateTotalAmounts(').length - 1
  assert.equal(source.split('fillMissingCurrency(').length - 1, calls, `${file}: un cálculo sin completar la moneda`)
}

console.log('feed-currency: OK')
