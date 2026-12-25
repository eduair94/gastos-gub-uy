/**
 * Los métodos que se agregan a un navegador viejo dan lo mismo que los nativos.
 * Corré: npx tsx tests/unit/array-polyfills.test.ts
 */
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { installArrayPolyfills } from '../../app/utils/array-polyfills'

const NAMES = ['toSorted', 'toReversed', 'toSpliced', 'with', 'findLast', 'findLastIndex']
type Method = (this: unknown, ...args: unknown[]) => unknown
const native = Object.fromEntries(NAMES.map(name => [name, (Array.prototype as unknown as Record<string, Method>)[name]!]))

// Un prototipo sin ninguno de los métodos, como el de Chrome 92.
const old: Record<string, Method> = {}
assert.deepEqual(installArrayPolyfills(old).sort(), [...NAMES].sort())
assert.deepEqual(Object.keys(old), [], 'no son enumerables')
assert.deepEqual(installArrayPolyfills(old), [], 'instalar dos veces no cambia nada')
assert.deepEqual(installArrayPolyfills(), [], 'un motor al día conserva los suyos')

const list = [5, 1, 10, 2, 1]
const cases: [string, unknown[]][] = [
  ['toSorted', []],
  ['toSorted', [(a: number, b: number) => b - a]],
  ['toReversed', []],
  ['toSpliced', []],
  ['toSpliced', [1]],
  ['toSpliced', [1, 2, 'x', 'y']],
  ['toSpliced', [-2, 1]],
  ['with', [0, 9]],
  ['with', [-1, 9]],
  ['findLast', [(n: number) => n < 3]],
  ['findLast', [(n: number) => n > 99]],
  ['findLastIndex', [(n: number) => n === 1]],
  ['findLastIndex', [(n: number) => n > 99]],
]
for (const [name, args] of cases) {
  for (const input of [list, []]) {
    if (name === 'with' && !input.length) continue
    const before = [...input]
    assert.deepEqual(old[name]!.apply(input, args), native[name]!.apply(input, args), `${name}(${args.join(', ')})`)
    assert.deepEqual(input, before, `${name} no cambia el original`)
  }
}
for (const index of [5, -6]) assert.throws(() => old.with!.call(list, index, 0), RangeError)

// Lo que vive de estos métodos en las librerías del navegador tiene que estar cubierto.
const app = join(__dirname, '../../app')
const roots = ['vuetify/lib', '@vuetify/v0/dist'].map(dir => join(app, 'node_modules', dir)).filter(existsSync)
const used = new Set<string>()
const scan = (dir: string): void => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) scan(path)
    else if (/\.m?js$/.test(entry.name)) {
      for (const [, name] of readFileSync(path, 'utf8').matchAll(/\.(toSorted|toReversed|toSpliced|findLast|findLastIndex)\(/g)) used.add(name!)
    }
  }
}
roots.forEach(scan)
for (const name of used) assert.ok(name in old, `Vuetify usa ${name} y no hay reemplazo`)

// El orden importa: la instalación corre antes de que arranque Vuetify.
const plugin = readFileSync(join(app, 'plugins/array-polyfills.client.ts'), 'utf8')
assert.match(plugin, /enforce: 'pre'/)

// Un navegador sin mapas de importación no resuelve `#entry`, y la página no responde.
assert.match(readFileSync(join(app, 'nuxt.config.ts'), 'utf8'), /^\s+entryImportMap: false,$/m)

console.log(`✓ array-polyfills: ${cases.length} casos iguales al nativo; Vuetify usa ${[...used].sort().join(', ') || '(sin node_modules)'}`)
