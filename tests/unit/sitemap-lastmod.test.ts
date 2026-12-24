// Run: npx tsx tests/unit/sitemap-lastmod.test.ts
//
// `lastmod` dice cuándo cambió la ficha, no cuándo corrió el job. Los rollups se reescriben cada 6 h:
// el 24-12-2026 el sitemap de proveedores declaraba 45.000 fichas «modificadas hoy», todos los días.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const source = (name: string) =>
  readFileSync(resolve(__dirname, `../../app/server/api/__sitemap__/${name}.ts`), 'utf8')

for (const name of ['suppliers', 'buyers', 'products']) {
  const code = source(name)
  assert.match(code, /lastmod: \w+\.lastAwardAt/, `${name}: lastmod sale de lastAwardAt`)
  assert.match(code, /select\('\w+ lastAwardAt'\)/, `${name}: el select pide lastAwardAt`)
}
assert.match(source('years'), /lastmod: y\.partial \?/, 'years: sólo el año en curso tiene fecha')

// Los tres rollups escriben el campo.
for (const job of ['refresh-analytics', 'refresh-product-analytics']) {
  const code = readFileSync(resolve(__dirname, `../../src/jobs/${job}.ts`), 'utf8')
  assert.match(code, /lastAwardAt: \{ \$max: '\$date' \}/, `${job}: calcula lastAwardAt`)
}

console.log('sitemap lastmod: OK')
