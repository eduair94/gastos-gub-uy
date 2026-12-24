// Run: npx tsx tests/unit/counted.test.ts
//
// Un número con su sustantivo sale de `useCounted()`. Escrito a mano daba «1 adjudicaciones entre
// 2026 y 2026» en las 13.656 fichas de proveedor con una sola adjudicación.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import es from '../../app/i18n/locales/es.json'
import en from '../../app/i18n/locales/en.json'

const APP = resolve(__dirname, '../../app')
const RANGE_KEYS = ['between', 'inYear']

function vueFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name)
    if (e.isDirectory()) return vueFiles(p)
    return e.name.endsWith('.vue') ? [p] : []
  })
}

function leaves(node: any, path = ''): [string, string][] {
  return Object.entries(node).flatMap(([k, v]) => {
    const p = path ? `${path}.${k}` : k
    return typeof v === 'string' ? [[p, v]] as [string, string][] : leaves(v, p)
  })
}

const locales = [['es', es as any], ['en', en as any]] as const

for (const [label, loc] of locales) {
  for (const [unit, raw] of Object.entries<string>(loc.common.counted)) {
    if (RANGE_KEYS.includes(unit)) continue
    const branches = raw.split('|').map(s => s.trim())
    assert.equal(branches.length, 2, `${label}: counted.${unit} necesita singular y plural`)
    assert.notEqual(branches[0], branches[1], `${label}: counted.${unit} repite la misma rama`)
    for (const b of branches) assert.ok(b.includes('{n}'), `${label}: counted.${unit} no escribe el número`)
  }

  // Un mensaje que es sólo «número + sustantivo» no puede tener una única forma.
  const fixedPlural = leaves(loc).filter(([, v]) => /^\{(n|count)\} \p{L}+$/u.test(v))
  // `casos.count` cuenta todas las fichas publicadas: nunca vale 1.
  const allowed = new Set(['casos.count'])
  assert.deepEqual(fixedPlural.filter(([k]) => !allowed.has(k)), [], `${label}: usá useCounted()`)

  // Los resúmenes reciben el número ya escrito.
  for (const page of ['suppliers', 'products', 'buyers']) {
    assert.ok(!/\{\w+\} (adjudicaciones|awards|organismos|agencies|proveedores|suppliers)\b/.test(loc[page].detail.summary),
      `${label}: ${page}.detail.summary fija el plural`)
  }
}

const used = new Set<string>()
for (const dir of ['pages', 'components', 'layouts']) {
  for (const file of vueFiles(join(APP, dir))) {
    const source = readFileSync(file, 'utf8')
    for (const m of source.matchAll(/\bcounted\('(\w+)'/g)) used.add(m[1]!)
    // «{{ formatNumber(x) }} {{ t('common.contracts').toLowerCase() }}» fijaba el plural.
    assert.ok(!/\}\} \{\{ t\('[\w.]+'\)\.toLowerCase\(\) \}\}/.test(source), `${file}: usá useCounted()`)
  }
}
assert.ok(used.size > 8, `sólo ${used.size} unidades en uso: el escaneo dejó de encontrar archivos`)
for (const unit of used) {
  for (const [label, loc] of locales) assert.ok(loc.common.counted[unit], `${label}: falta common.counted.${unit}`)
}

// Una lista paginada sin `<PaginatedList>` muestra su mensaje de lista vacía en `?page=999`.
// Las dos excepciones guardan la página en estado local: su URL nunca pide una página que no existe.
const localState = ['investigaciones/casos/index.vue', 'investigaciones/temas/[tema].vue']
const bare = vueFiles(join(APP, 'pages'))
  .filter(f => /^\s*<DataPager$/m.test(readFileSync(f, 'utf8')))
  .map(f => f.slice(join(APP, 'pages').length + 1).replace(/\\/g, '/'))
assert.deepEqual(bare.sort(), localState, 'usá <PaginatedList>, no <DataPager>, en una lista con ?page=')

console.log('counted: OK')
