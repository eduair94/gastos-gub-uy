/**
 * El enlace «ver en el explorador» abre las mismas compras que la ficha.
 *
 * El 24-12-2026 las ~1.000 fichas derivadas mandaban `supplierIds`, `hasReiteracion` y `ocids`. El
 * explorador no leía ninguno y abría TODAS las adjudicaciones, sin avisar.
 */
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { casoExplorerQuery, listCuratedCasoDefs } from '../../app/server/utils/casos'

const root = join(__dirname, '../..')
const page = readFileSync(join(root, 'app/pages/contracts/index.vue'), 'utf8')
const read = new Set([...page.matchAll(/\bq\.(\w+)|route\.query\.(\w+)/g)].map(m => m[1] ?? m[2]))
const sent = page.slice(page.indexOf('const apiQueryNow'), page.indexOf('const apiQuery ='))

const RUT = '212532360016'
const derived = [
  { buyerIds: ['98-1'], hasReiteracion: true },
  { supplierIds: [`R/${RUT}`, `R${RUT}`, 'X/USA35-2602169'], hasReiteracion: true },
  { ocids: ['ocds-yfs5dr-1', 'ocds-yfs5dr-2'], allStages: true },
]
for (const query of [...listCuratedCasoDefs().flatMap(def => def.query ? [def.query] : []), ...derived]) {
  for (const key of Object.keys(casoExplorerQuery(query))) {
    assert.ok(read.has(key), `el explorador no lee «${key}»: ${JSON.stringify(query)}`)
    assert.ok(sent.includes(`q.${key} =`), `el explorador lee «${key}» y no lo manda a la API`)
  }
}

assert.deepEqual(casoExplorerQuery(derived[1]!), {
  tag: 'award', suppliers: `${RUT},X/USA35-2602169,XUSA35-2602169`, hasReiteracion: 'true',
}, 'el RUT cubre sus grafías con una sola etiqueta')
assert.equal(casoExplorerQuery(derived[2]!).tag, '', 'todas las etapas: sin `tag` el explorador abre sólo adjudicaciones')

// Los enlaces escritos en las páginas.
const vue = ['app/pages', 'app/components'].flatMap(dir =>
  readdirSync(join(root, dir), { recursive: true, encoding: 'utf8' }).filter(f => f.endsWith('.vue')).map(f => join(root, dir, f)))
const links = vue.flatMap(file => readFileSync(file, 'utf8').match(/\/contracts\?[^ `')]+/g) ?? [])
assert.ok(links.length > 15, 'hay enlaces para revisar')
for (const key of [...links.join(' ').matchAll(/[?&](\w+)=/g)].map(m => m[1]!)) assert.ok(read.has(key), `un enlace manda «${key}» y el explorador no lo lee`)

console.log('caso-explorer-query: ok')
