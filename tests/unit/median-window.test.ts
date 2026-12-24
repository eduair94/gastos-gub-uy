/** La mediana de dos compras de 1.000 y 900.000 es 450.500. El resumen del explorador decía 900.000. */
import assert from 'node:assert/strict'
import { mean, medianWindow } from '../../shared/utils/median-window'

const medianOf = (sorted: number[]) => {
  const { skip, limit } = medianWindow(sorted.length)
  return mean(sorted.slice(skip, skip + limit))
}
assert.equal(medianOf([1000, 900000]), 450500)
assert.equal(medianOf([7]), 7)
assert.equal(medianOf([1, 2, 9]), 2)
assert.equal(medianOf([1, 2, 4, 9]), 3)
assert.equal(mean([]), null)
console.log('median-window: ok')
