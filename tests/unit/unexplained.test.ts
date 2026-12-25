/**
 * «Sin explicación» nombra a una empresa. Todas las vistas usan la misma regla: sin motivo para la IA y
 * con un precio de una vez y media el techo o más.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parseAnomalyRssScope } from '../../app/server/utils/anomaly-rss'
import { UNEXPLAINED_PRICE } from '../../shared/utils/unexplained'

const { filter } = parseAnomalyRssScope({ ai: 'unexplained' })
assert.deepEqual({ ...filter }.$expr, UNEXPLAINED_PRICE.$expr)
assert.equal(filter['aiVerdict.explainable'], 'no')
assert.equal(parseAnomalyRssScope({ ai: 'explainable' }).filter.$expr, undefined)

for (const file of [
  'app/server/api/analytics/anomalies.get.ts', 'app/server/utils/anomaly-rss.ts', 'src/jobs/cross-provider-anomalies.ts',
  'src/jobs/refresh-integrity-signals.ts', 'src/jobs/lib/daily-leads.ts',
]) {
  const source = readFileSync(file, 'utf8')
  assert.match(source, /UNEXPLAINED_PRICE\b/, file)
  assert.doesNotMatch(source, /["']aiVerdict\.explainable["']:\s*["']no["']/, `${file} define su propia regla`)
}
console.log('unexplained: ok')
process.exit(0)
