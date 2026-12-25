/**
 * En el teléfono, la tarjeta de `<DataTable>` pone la etiqueta y el valor en una línea.
 *
 * El 25-12-2026 los apilaba siempre: cada ítem de una compra ocupaba 561 px y la ficha
 * de 366 ítems medía 60.748 px. Con la etiqueta al lado del valor, el mismo ítem ocupa 430 px.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const APP = join(__dirname, '../../app')
const read = (path: string) => readFileSync(join(APP, path), 'utf8').replace(/\r\n/g, '\n')

const table = read('components/DataTable.vue')
const mobile = table.slice(table.indexOf('@media (max-width: 760px)'))
const cell = /\.dt__td:not\(\.dt__td--primary\) \{([^}]*)\}/.exec(mobile)?.[1] ?? ''
assert.match(cell, /flex-flow: row wrap/, 'la etiqueta y el valor comparten línea, y un valor largo baja')
assert.match(/\.dt__label \{([^}]*)\}/.exec(mobile)?.[1] ?? '', /flex: 0 0 \d+%/, 'las etiquetas alinean los valores')

// Las otras tablas que pasan a tarjeta siguen la misma regla.
for (const [path, label] of [
  ['assets/scss/main.scss', /\.dtable td::before \{([^}]*)\}/],
  ['components/InvLedger.vue', /\.ilg tbody td\[data-label\]::before \{([^}]*)\}/],
  ['components/CallBidEstimate.vue', /\.est__td\[data-label\]::before \{([^}]*)\}/],
] as const) {
  assert.match(label.exec(read(path))?.[1] ?? '', /flex: 0 0 \d+%/, `${path}: el rótulo comparte línea con el valor`)
}

const contract = read('pages/contracts/[id].vue')
const preview = Number(/const ITEMS_PREVIEW = (\d+)/.exec(contract)?.[1])
assert.ok(preview > 0 && preview <= 40, `la ficha abre con ${preview} ítems: el resto se pide con un botón`)

// `overflow-x: clip` esconde lo que no entra. Un `nowrap` sin límite de ancho corta el texto.
const bare = read('pages/cookies.vue').replace(/@media[^{]*\{(?:[^{}]*\{[^}]*\})*[^}]*\}/g, '')
assert.doesNotMatch(bare, /\.ck__dur \{[^}]*nowrap/, 'el plazo de una cookie entra en el teléfono')

console.log('table-cards: ok')
