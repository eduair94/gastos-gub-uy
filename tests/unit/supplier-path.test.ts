// Run: npx tsx tests/unit/supplier-path.test.ts
//
// Guards the bug that disavowed the whole supplier sitemap: the slash inside a
// supplier id is a PATH SEPARATOR. Encoding it to %2F yields a second URL for
// the same supplier, and the page's own canonical then points away from every
// row the sitemap submitted.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { supplierPath } from '../../shared/utils/supplier-path'

// The four id shapes the corpus actually carries.
assert.equal(supplierPath('R/210002980010'), '/suppliers/R/210002980010')
assert.equal(supplierPath('C/1.018.225-6'), '/suppliers/C/1.018.225-6')
assert.equal(supplierPath('X/CHECHE-103.194.266'), '/suppliers/X/CHECHE-103.194.266')
assert.equal(supplierPath('T/05013'), '/suppliers/T/05013')

// An id with no slash at all still works.
assert.equal(supplierPath('214172500012'), '/suppliers/214172500012')

// More than one slash keeps every separator.
assert.equal(supplierPath('A/B/C'), '/suppliers/A/B/C')

// The separator must NEVER be escaped.
for (const id of ['R/210002980010', 'C/1.018.225-6', 'A/B/C']) {
  assert.ok(!supplierPath(id).includes('%2F'), `escaped separator in ${id}`)
}

// Characters that are genuinely unsafe in a path segment still get encoded.
assert.equal(supplierPath('R/A B'), '/suppliers/R/A%20B')
assert.equal(supplierPath('R/A?B'), '/suppliers/R/A%3FB')
assert.equal(supplierPath('R/A#B'), '/suppliers/R/A%23B')

// The helper must agree with the expression the page canonicalises with,
// otherwise the sitemap and the canonical drift apart again.
const pageExpression = (id: string) =>
  `/suppliers/${id.split('/').map(encodeURIComponent).join('/')}`
for (const id of ['R/210002980010', 'C/1.018.225-6', 'X/CHECHE-103.194.266', 'A/B/C', 'plain']) {
  assert.equal(supplierPath(id), pageExpression(id), `drift on ${id}`)
}

// Ningún enlace arma la URL a mano. El 24-12-2026 la portada, /gastos, las fichas de organismo y las
// 47.068 de producto enlazaban a `/suppliers/R%2F…`: la ruta con nombre codifica la barra.
const APP = resolve(__dirname, '../../app')
const vueFiles = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const p = join(dir, e.name)
  return e.isDirectory() ? vueFiles(p) : e.name.endsWith('.vue') ? [p] : []
})
const files = [...vueFiles(join(APP, 'pages')), ...vueFiles(join(APP, 'components'))]
assert.ok(files.length > 100, `sólo ${files.length} archivos: el escaneo dejó de encontrarlos`)
for (const file of files) {
  const code = readFileSync(file, 'utf8')
  assert.ok(!/[`}]\/suppliers\/\$\{/.test(code), `${file}: usá supplierPath()`)
  assert.ok(!code.includes("'suppliers-id'"), `${file}: la ruta con nombre codifica la barra; usá supplierPath()`)
}

console.log('supplier path encoding: OK')
