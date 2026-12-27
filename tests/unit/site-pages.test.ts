// Lo que lee el asistente: el índice de páginas, la búsqueda, el texto de una página y la transcripción.
// Run: npx tsx tests/unit/site-pages.test.ts
import assert from 'node:assert/strict'
import { decodeEntities, htmlToText, mainContent, splitText } from '../../app/server/utils/html-text'
import { findSitePage, SITE_PAGES } from '../../app/server/utils/site-pages'
import { buildSiteIndex, searchSite, type SiteDocument } from '../../app/server/utils/site-search'
import { findPassages } from '../../app/server/utils/transcript-search'
import { staticPages } from '../../scripts/build-site-pages.mjs'

// Una página nueva entra al índice: npm run build:site-pages
assert.deepEqual(SITE_PAGES.map(page => page.path), staticPages(), 'corré `npm run build:site-pages`')
for (const page of SITE_PAGES) assert.ok(page.title && page.description, `${page.path} no tiene título o descripción`)

assert.equal(findSitePage('/investigaciones/sunca')?.path, '/investigaciones/sunca')
assert.equal(findSitePage('https://conlatuya.checkleaked.cc/about/?x=1#y')?.path, '/about')
assert.equal(findSitePage('/')?.path, '/')
for (const path of ['/app/alertas', '/login', '/contracts/1', '/nada', '/about/../app', '//', '']) {
  const found = findSitePage(path)?.path
  assert.ok(found === undefined || found === '/', `${path} → ${found}`)
}

const documents: SiteDocument[] = [
  ...SITE_PAGES.map(p => ({ kind: 'page' as const, path: p.path, title: p.title, summary: p.description, extra: p.headings.join(' ') })),
  { kind: 'cases', id: 'puente', path: '/investigaciones/casos/puente', title: 'El puente de la laguna', summary: 'Una obra observada' },
]
const index = buildSiteIndex(documents)
const first = (q: string) => searchSite(index, q, 5).items[0]?.path
assert.equal(first('convenio de la construcción'), '/investigaciones/sunca')
assert.equal(first('timbre profesional'), '/timbre-profesional')
assert.equal(first('puente laguna'), '/investigaciones/casos/puente')
assert.equal(first('CONSTRUCCION convenio'), first('construcción convenio'), 'sin mirar tildes ni mayúsculas')
assert.deepEqual(searchSite(index, 'zzzz', 5), { items: [], total: 0 })
assert.deepEqual(searchSite(index, '¿?', 5), { items: [], total: 0 })

const html = '<main><nav>menú</nav><div id="contenido" class="x"><h1>T&iacute;tulo &amp; m&#225;s</h1><p>Uno <a href="/about">acá</a> y <a href="#x">ancla</a>.</p>'
  + '<button>Tocá <svg><path d="M0"/></svg></button><ul><li>a</li><li>b</li></ul><table><tr><td>1</td><td>2</td></tr></table><!-- c --></div></main>'
const text = htmlToText(mainContent(html), 'https://s.example')
assert.match(text, /^# T&iacute;tulo & más/)
assert.match(text, /Uno \[acá\]\(https:\/\/s\.example\/about\) y ancla/)
assert.match(text, /- a\n- b/)
assert.match(text, /1 \| 2/)
assert.ok(!/Tocá|menú|M0/.test(text))
assert.equal(mainContent('<p>sin contenido</p>'), '')
assert.equal(decodeEntities('&#0;&#99999999;a'), '&#99999999;a')
const parts = splitText(Array.from({ length: 40 }, (_, i) => `Párrafo ${i} ${'x'.repeat(50)}`).join('\n\n'), 500)
assert.ok(parts.length > 3 && parts.every(p => p.length <= 500))
assert.deepEqual(splitText('corto', 500), ['corto'])

const segments = Array.from({ length: 60 }, (_, i) => ({ t: i * 5, txt: i === 21 ? 'la salud' : i === 22 ? 'mental es ley' : `palabra ${i}` }))
const { passages, total } = findPassages(segments, 'Salud mental')
assert.equal(total, 1)
assert.match(passages[0]!.text, /la salud mental es ley/)
assert.ok(passages[0]!.t <= 105 && passages[0]!.t >= 70)
assert.equal(findPassages(segments, '  ').total, 0)

console.log(`site-pages: ok (${SITE_PAGES.length} páginas)`)
