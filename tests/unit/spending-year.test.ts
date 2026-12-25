/**
 * Un año parcial no se compara con el anterior.
 *
 * Hasta el 25-12-2026 /gastos/2026 abría con «una caída de 26,6 % frente a 2025», y eso mostraba Google.
 * El 1 de enero /gastos/2027 habría dicho «una caída de 99,9 %».
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isIndexableYear, spendingYearView } from '../../app/server/utils/spending-year'
import type { ISpendingTrendYear } from '../../shared/models/spending_trend'

const year = (over: Partial<ISpendingTrendYear>) => ({
  year: 2026, partial: true, releases: 73_000, nominalUyu: 131e9, bridge: { base: 179e9, total: 131e9 },
  topBuyers: [{ key: 'a' }], topCategories: [{ key: 'b' }], priceQuantity: { price: 1 },
  events: [{ title: 'Chofer', share: 0.22 }], narrativeEs: 'una caída de 26,6%', narrativeEn: 'down 26.6%', ...over,
}) as unknown as ISpendingTrendYear

const running = spendingYearView(year({}))
assert.equal(running.bridge, null)
assert.equal(running.priceQuantity, null)
assert.deepEqual([running.topBuyers, running.topCategories], [[], []])
assert.equal(running.events[0]!.share, null, 'la parte del cambio depende de la comparación')
assert.equal(running.events[0]!.title, 'Chofer', 'la compra se muestra igual')
assert.equal(running.narrativeEs + running.narrativeEn, '')
assert.deepEqual(running.missingBuyers, [], 'un documento viejo no trae el campo')

const closed = spendingYearView(year({ partial: false }))
assert.ok(closed.bridge && closed.priceQuantity && closed.topBuyers.length)
assert.equal(closed.events[0]!.share, 0.22)
assert.match(closed.narrativeEs, /26,6/)

assert.equal(isIndexableYear(year({})), true, 'el año en curso, ya avanzado')
assert.equal(isIndexableYear(year({ year: 2027, releases: 40 })), false, 'el 1 de enero')
assert.equal(isIndexableYear(year({ year: 2002, partial: false, bridge: null })), false, 'sin año anterior')

const page = readFileSync(join(__dirname, '../../app/pages/gastos/[year].vue'), 'utf8')
assert.match(page, /noindex: notFound\.value \|\| y\.value\?\.indexable === false/, 'la página y el sitemap usan la misma regla')

console.log('spending-year: ok')
