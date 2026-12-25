/**
 * Corré con: npx tsx tests/unit/missing-imports.test.ts
 *
 * Nuxt importa solo lo de `app/composables` y `app/utils`. Lo de `shared/` se importa a mano, y ni el
 * lint ni el build avisan si falta: la página compila y da 500 al abrirse. El 24-12-2026
 * /analytics/senales estuvo caída por eso.
 */
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const files = (dir: string, skip = /node_modules|^\.|dist/): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  if (skip.test(e.name)) return []
  const path = join(dir, e.name)
  return e.isDirectory() ? files(path) : /\.(?:ts|vue)$/.test(e.name) && !e.name.endsWith('.d.ts') ? [path] : []
})
const EXPORT = /^export (?:async )?(?:function\*?|const|let|class|enum) (\w+)/gm
const exportsOf = (paths: string[]): Set<string> => new Set(paths.flatMap(p => [...readFileSync(p, 'utf8').matchAll(EXPORT)].map(m => m[1]!)))

const app = join(__dirname, '../../app')
const auto = exportsOf([...files(join(app, 'composables')), ...files(join(app, 'utils'))])
const byHand = [...exportsOf(files(join(__dirname, '../../shared')))].filter(name => !auto.has(name) && name.length > 3)

/** Los nombres de `shared/` que el archivo usa como función sin importarlos ni declararlos. */
export function missing(source: string): string[] {
  const code = source.replace(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->|(?<![:'"`])\/\/.*$/gm, '')
  const words = new Set(code.match(/\b\w+\b/g))
  return byHand.filter(name => words.has(name)
    && new RegExp(`(?<![.\\w$'"-])${name}\\(`).test(code)
    && !new RegExp(`import[^;'"]*\\b${name}\\b[^;'"]*from|(?:function|const|let|class)\\s+${name}\\b|(?:const|let) \\{[^}]*\\b${name}\\b|\\b${name}\\s*(?::\\s*\\w+\\s*)?=\\s*(?:await )?(?:import|require)|\\b${name}\\([^)]*\\)\\s*(?::[^{=]+)?\\{`).test(code))
}

assert.deepEqual(missing(`<script setup>const x = toQueryListParam('a')</script>`), ['toQueryListParam'])
assert.deepEqual(missing(`import { toQueryListParam } from '#shared/utils/query-list'\ntoQueryListParam('a')`), [])

const broken = files(app).flatMap(path => missing(readFileSync(path, 'utf8')).map(name => `${path.slice(app.length + 1)}: ${name}`))
assert.deepEqual(broken, [], `usan una función de shared/ sin importarla:\n${broken.join('\n')}`)

console.log(`missing-imports: ok (${byHand.length} nombres)`)
