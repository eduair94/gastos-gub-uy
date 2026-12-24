// El porcentaje por categoría se publica como «del gasto informado»: el denominador es el alcance
// entero, no la suma del ranking.
// Run: npx tsx tests/unit/category-share.test.ts
import assert from 'node:assert/strict'
import { categoryShares, categoryStages } from '../../src/jobs/refresh-analytics'

const stages = categoryStages({ tag: 'award' }, 20).map(stage => Object.keys(stage)[0])
assert.ok(
  stages.indexOf('$setWindowFields') > stages.indexOf('$group')
  && stages.indexOf('$setWindowFields') < stages.indexOf('$limit'),
  'el total del alcance se calcula antes de cortar el ranking',
)

const rows = categoryShares([
  { _id: 'CRUDO', totalAmount: 160, contractCount: 5, scopeTotal: 2000 },
  { _id: null, totalAmount: 40, contractCount: 9, scopeTotal: 2000 },
])
assert.deepEqual(rows.map(r => [r.category, r.percentage, r.rank]), [['CRUDO', 8, 1], ['Unknown', 2, 2]])
assert.equal(categoryShares([{ _id: 'X', totalAmount: 0, contractCount: 1, scopeTotal: 0 }])[0]?.percentage, 0)

console.log('category-share: ok')
process.exit(0)
