// Run: npx tsx tests/unit/safe-storage.test.ts
//
// Con las cookies bloqueadas, leer `window.localStorage` lanza un SecurityError. El 24-12-2026 eso
// dejaba todas las páginas en «Algo salió mal».
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { readStored, writeStored } from '../../app/utils/safe-storage'

const blocked = { get: () => { throw new Error('SecurityError') } }
const g = globalThis as any

g.window = Object.defineProperties({}, { localStorage: blocked, sessionStorage: blocked })
assert.equal(readStored('k'), null)
assert.equal(writeStored('k', 'v'), false)
assert.equal(readStored('k', 'sessionStorage'), null)

const data = new Map<string, string>()
g.window = {
  localStorage: {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => data.set(k, v),
    removeItem: (k: string) => data.delete(k),
  },
}
assert.equal(writeStored('k', 'v'), true)
assert.equal(readStored('k'), 'v')
assert.equal(writeStored('k', null), true)
assert.equal(readStored('k'), null)

// Nadie toca el almacenamiento ni arma un diálogo por su cuenta.
const APP = resolve(__dirname, '../../app')
const sources = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const p = join(dir, e.name)
  return e.isDirectory() ? sources(p) : /\.(vue|ts)$/.test(e.name) ? [p] : []
})
const files = ['pages', 'components', 'composables', 'plugins', 'layouts', 'utils'].flatMap(d => sources(join(APP, d)))
assert.ok(files.length > 150, `sólo ${files.length} archivos: el escaneo dejó de encontrarlos`)

const direct = files.filter((f) => {
  // Los dos guiones de arranque (`theme.ts`, `consent-boot.ts`) corren antes que la app y traen su
  // propio `try`. Se saca sólo la constante: el resto del archivo se revisa igual.
  const code = readFileSync(f, 'utf8').replace(/\r/g, '')
    .replace(/^export const (?:theme|consent)BootScript = [\s\S]*?\n\n/m, '')
  return /\b(localStorage|sessionStorage)\.(get|set|remove)Item/.test(code)
})
assert.deepEqual(direct, [], 'usá readStored() y writeStored()')

const dialogs = files.filter(f => /<v-dialog$/m.test(readFileSync(f, 'utf8').replace(/\r/g, '')))
  .map(f => f.split(/[\\/]/).pop())
// FeedbackDialog devuelve el foco por su cuenta: se abre desde un estado global.
assert.deepEqual(dialogs.sort(), ['FeedbackDialog.vue', 'SiteDialog.vue'], 'usá <SiteDialog>')

console.log('safe storage: OK')
