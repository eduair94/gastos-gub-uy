/**
 * La franja «Uruguay a la vista»: la lista es la misma, y en el mismo orden, en los repos de Cambio
 * Uruguay, Trama y Antojo. Va antes de la barra, que es la que queda fija, y no sale al imprimir.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { FAMILY_NAME, FAMILY_PAGE, FAMILY_SITES } from '../../app/utils/siteFamily'

assert.deepEqual([FAMILY_NAME, FAMILY_PAGE], ['Uruguay a la vista', 'https://cambio-uruguay.com/proyectos'])
assert.deepEqual(FAMILY_SITES.map(site => [site.name, site.href]), [
  ['Cambio Uruguay', 'https://cambio-uruguay.com/'],
  ['Con la tuya', 'https://conlatuya.checkleaked.cc/'],
  ['Trama', 'https://tramasalud.uy/'],
  ['Antojo', 'https://antojate.uy/'],
])

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')
const layout = read('app/layouts/default.vue')
const strip = layout.indexOf('<SiteFamilyStrip />')
assert.ok(strip > layout.indexOf('class="u-skip"'), 'la franja va después del enlace para saltar al contenido')
assert.ok(strip < layout.indexOf('<header class="topbar">'), 'la franja va antes de la barra')
assert.match(read('app/assets/scss/_print.scss'), /\.family,\s*\n\s*\.topbar,/)

console.log('site-family: ok')
