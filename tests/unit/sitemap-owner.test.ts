/**
 * Los sitemaps con datos no pueden salir vacíos. Sin DB ni red. Correr:
 *   npx tsx tests/unit/sitemap-owner.test.ts
 *
 * QUÉ PROTEGE. `@nuxtjs/sitemap` 9 descarta las URLs sin dueño de todo sitemap que no sea por
 * idioma. El 24-12-2026 eso sacó del índice más de 100.000 URLs, con código 200 en cada archivo.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ownSitemapUrls } from '../../app/server/utils/sitemap-owner'

let failed = 0
function ok(name: string, cond: boolean): void {
  console.log(`  ${cond ? '✓' : '✗'} ${name}`)
  if (!cond) failed++
}

const source = [{ loc: '/buyers/1-1' }, { loc: '/buyers/2-1' }]
const owned = ownSitemapUrls('buyers', source) as Array<{ loc: string, _sitemap?: string }>
ok('cada URL queda a nombre de su sitemap', owned.length === 2 && owned.every(u => u._sitemap === 'buyers'))
ok('no toca la lista de la fuente, que es compartida', source.every(u => !('_sitemap' in u)))
ok('acepta URLs escritas como texto', JSON.stringify(ownSitemapUrls('years', ['/gastos/2024'])) === '[{"loc":"/gastos/2024","_sitemap":"years"}]')

const chosen = ownSitemapUrls('buyers', [{ loc: '/a', _sitemap: 'cases' }, { loc: '/b', _sitemap: false as const }])
ok('respeta un dueño ya elegido', JSON.stringify(chosen) === '[{"loc":"/a","_sitemap":"cases"},{"loc":"/b","_sitemap":false}]')

const pages = [{ loc: '/en' }]
ok('deja los sitemaps por idioma como están', ownSitemapUrls('en-pages', pages) === pages && ownSitemapUrls('es-UY-pages', pages) === pages)

const deploy = readFileSync(join(__dirname, '..', '..', 'scripts', 'deploy-dashboard.mjs'), 'utf8')
ok('el deploy mira los sitemaps antes de publicar', /await checkSitemaps\(SMOKE_PORT\)/.test(deploy))

if (failed) process.exit(1)
