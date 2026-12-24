/**
 * La comparación por partido no cuenta como $ 0 a quien no publicó. Sin red.
 * Run: npx tsx tests/unit/party-comparison.test.ts
 */
import assert from 'node:assert/strict'
import { aggregateByParty, type DeptRow } from '../../app/utils/party-comparison'

const dept = (buyerId: string, total: number, contracts: number) => ({
  buyerId, year: 2025, total, contracts, totalRecords: 100, pricedRecords: contracts, directCount: 0, tenderCount: 0,
  otherMethodCount: 0, methodKnown: 0, top5Share: null, supplierCount: 0, anomalyCountRank3: 0, party: 'PN',
}) as unknown as DeptRow

const rows = [dept('a', 1000, 5), dept('b', 3000, 5), dept('c', 0, 0), dept('d', 0, 0), dept('e', 0, 0)]
const population = { a: 10, b: 10, c: 10, d: 10, e: 10 }

const [perCapita] = aggregateByParty(rows, 'perCapita', population)
assert.deepEqual([perCapita!.median, perCapita!.aggregate, perCapita!.nWithData, perCapita!.nDepts], [200, 200, 2, 5])
const [none] = aggregateByParty(rows.slice(2), 'total', population)
assert.deepEqual([none!.median, none!.aggregate], [null, null])
// Un indicador que no depende de los montos sí cuenta a los cinco.
assert.equal(aggregateByParty(rows, 'priceCoverage', population)[0]!.nWithData, 5)

console.log('party-comparison: OK')
process.exit(0)
