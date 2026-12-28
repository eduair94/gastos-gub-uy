/**
 * `?page=` en la canónica y en el índice.
 *
 * El 24-12-2026 `/contracts?page=99999` y `/about?page=7` eran indexables con canónica propia.
 */
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pageFromQuery, queryText, yearFromQuery } from '../../app/utils/route-query'
import { canonicalUrl, seoPage } from '../../app/utils/seo-page'

assert.deepEqual(seoPage('2', 10), { suffix: '?page=2', beyond: false })
assert.equal(pageFromQuery('10'), 10)

// Un año inválido no llega a la API, que le contesta 400.
assert.equal(yearFromQuery('2025'), '2025')
assert.equal(yearFromQuery(['2024', '2025']), '2024')
for (const bad of ['abc', '20255', '2025 ', '', null, undefined]) assert.equal(yearFromQuery(bad), '', `«${String(bad)}» no es un año`)
assert.deepEqual(seoPage('10', 10), { suffix: '?page=10', beyond: false })
assert.deepEqual(seoPage('11', 10), { suffix: '?page=11', beyond: true })
assert.deepEqual(seoPage('2', null), { suffix: '?page=2', beyond: false }, 'sin total no se saca del índice')
assert.deepEqual(seoPage('7', undefined), { suffix: '', beyond: false }, 'una página que no pagina ignora el parámetro')
for (const bad of [undefined, '', '1', '0', '-3', '2.5', 'abc', ['2', '3']]) {
  assert.deepEqual(seoPage(bad, 10), { suffix: '', beyond: false }, `«${String(bad)}» no es una página`)
  if (!Array.isArray(bad)) assert.equal(pageFromQuery(bad), 1, `«${String(bad)}» abre la primera página`)
}

// La portada en inglés decía `/en/` y su sitemap `/en`.
const SITE = 'https://example.uy'
assert.equal(canonicalUrl(SITE, '/en/'), `${SITE}/en`)
assert.equal(canonicalUrl(SITE, '/'), `${SITE}/`)
assert.equal(canonicalUrl(`${SITE}/`, '//contracts/'), `${SITE}/contracts`)
assert.equal(canonicalUrl(SITE, '/suppliers/R/210002980010'), `${SITE}/suppliers/R/210002980010`)

// Una página que lee `?page=` y no declara `pages` le dice a Google que sus páginas 2..N son la 1.
const PAGES = join(__dirname, '../../app/pages')
const files = readdirSync(PAGES, { recursive: true, encoding: 'utf8' }).filter(f => f.endsWith('.vue'))
const missing = files.filter((f) => {
  const src = readFileSync(join(PAGES, f), 'utf8')
  return src.includes('route.query.page') && src.includes('useSeo(') && !/^\s+pages(:|,)/m.test(src.slice(src.indexOf('useSeo(')))
})
assert.deepEqual(missing, [], 'todo listado con ?page= declara `pages` en useSeo')
assert.deepEqual(files.filter(f => /Number(\.parseInt)?\((String\()?route\.query\.page/.test(readFileSync(join(PAGES, f), 'utf8'))), [], 'el número de página se lee con pageFromQuery')

// `?search=a&search=b` llega como lista: ocho listados respondían 500.
assert.equal(queryText(['a', 'b']), 'a')
assert.equal(queryText('a', 'z'), 'a')
assert.equal(queryText('', 'z'), '')
for (const none of [undefined, null, [], [null]]) assert.equal(queryText(none, 'z'), 'z')
assert.equal(pageFromQuery(['2', '3']), 2)
const casts = files.filter(f => /route\.query\.\w+ as string/.test(readFileSync(join(PAGES, f), 'utf8')))
assert.deepEqual(casts, [], 'un parámetro de texto se lee con queryText')

console.log('seo-page: OK')
