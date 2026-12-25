/**
 * Las direcciones en español llevan a una página que existe, y no tapan una página real.
 */
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const app = join(__dirname, '../../app')
const config = readFileSync(join(app, 'nuxt.config.ts'), 'utf8')
const block = config.slice(config.indexOf('...Object.fromEntries(Object.entries({'), config.indexOf('}).map(([from, to])'))
const aliases = [...block.matchAll(/'(\/[^']+)': '(\/[^']+)'/g)].map(m => [m[1]!, m[2]!] as const)
assert.ok(aliases.length >= 15)

const isPage = (path: string) => [`${path}.vue`, `${path}/index.vue`].some(f => existsSync(join(app, 'pages', f)))
for (const [from, to] of aliases) {
  assert.ok(isPage(to.replace('/**', '')), `${from} apunta a ${to}, que no existe`)
  assert.ok(!isPage(from.replace('/**', '')), `${from} es una página real`)
  // Un alias con hijos no puede tapar las páginas que cuelgan de esa carpeta.
  if (from.endsWith('/**')) assert.ok(!existsSync(join(app, 'pages', from.replace('/**', ''))), `${from} tapa páginas reales`)
  assert.equal(from.endsWith('/**'), to.endsWith('/**'))
}

console.log('spanish-aliases: ok')
