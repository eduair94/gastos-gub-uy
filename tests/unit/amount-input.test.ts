/**
 * Un monto escrito a mano se lee como lo entiende quien lo escribe.
 *
 * Con `type="number"`, escribir `1.000.000` filtraba desde 10.000 (medido en vivo el 24-12-2026).
 *
 * Corré: npx tsx tests/unit/amount-input.test.ts
 */
import assert from 'node:assert/strict'
import { isRangeInverted, parseAmountInput } from '../../app/utils/amount-input'

const CASES: Array<[string | number | null | undefined, number | null | undefined]> = [
  ['1.000.000', 1_000_000],
  ['1,000,000', 1_000_000],
  ['500.000', 500_000],
  ['1.000', 1000],
  ['1000000', 1_000_000],
  ['$ 1.000.000', 1_000_000],
  ['1 000 000', 1_000_000],
  ['1.234.567,89', 1_234_567.89],
  ['1,234,567.89', 1_234_567.89],
  ['1,5', 1.5],
  ['10.50', 10.5],
  ['0', 0],
  // A medio escribir: no se pierde lo que ya vale.
  ['1.', 1],
  // Vacío: sin filtro.
  ['', null],
  ['  ', null],
  [null, null],
  [undefined, null],
  // No es un monto.
  ['1.000.0', undefined],
  ['1.0000', undefined],
  ['1.000,000.000', undefined],
  ['-5', undefined],
  ['5 millones', undefined],
  ['1e6', undefined],
  // Un número ya leído vuelve igual.
  [2500, 2500],
]
for (const [input, expected] of CASES) {
  assert.equal(parseAmountInput(input), expected, `${JSON.stringify(input)} debería dar ${expected}`)
}

assert.equal(isRangeInverted(5_000_000, 1000), true)
assert.equal(isRangeInverted(1000, 1000), false)
assert.equal(isRangeInverted(1000, null), false)
assert.equal(isRangeInverted(undefined, 1000), false)

console.log(`OK: ${CASES.length} montos escritos a mano`)
