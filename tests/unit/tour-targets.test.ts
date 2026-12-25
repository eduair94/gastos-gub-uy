/**
 * Cada paso de un recorrido guiado señala un elemento que se ve.
 *
 * El 25-12-2026, en el teléfono, «Filtrá el gasto» marcaba la columna de filtros, que ahí está
 * oculta. El globo aparecía arriba de todo y no señalaba nada.
 */
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { buildTour } from '../../app/utils/tours'

const APP = join(__dirname, '../../app')
const vue = (dir: string): string[] => readdirSync(join(APP, dir), { recursive: true, encoding: 'utf8' })
  .filter(name => name.endsWith('.vue'))
  .map(name => readFileSync(join(APP, dir, name), 'utf8'))
const markup = [...vue('pages'), ...vue('components')].join('\n')

for (const loggedIn of [true, false]) {
  for (const id of ['explore', 'alerts'] as const) {
    for (const step of buildTour(id, { t: key => key, loggedIn, authEnabled: true })) {
      const anchor = /data-tour="([^"]+)"/.exec(step.element ?? '')?.[1]
      if (step.element) assert.ok(anchor && markup.includes(`data-tour="${anchor}"`), `${id}: nadie lleva el ancla ${step.element}`)
    }
  }
}

const explorer = readFileSync(join(APP, 'pages/contracts/index.vue'), 'utf8')
const button = explorer.slice(explorer.indexOf('class="railtoggle"'), explorer.indexOf('class="railtoggle__n"'))
assert.ok(button.includes('data-tour="explorer-filters"'), 'en el teléfono, el paso de filtros señala el botón que los abre')
assert.match(readFileSync(join(APP, 'composables/useTour.ts'), 'utf8'), /element: element \? \(\) => visibleTarget\(element\)/)

console.log('tour-targets: ok')
