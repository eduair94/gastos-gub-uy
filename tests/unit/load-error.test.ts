/**
 * Una página cuya API falla lo dice.
 *
 * El 24-12-2026, con la API caída, /parlamento decía «Todavía no hay sesiones resumidas» y
 * /analytics/partidos le pedía al lector «Corré el job refresh-dept-indicators».
 */
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isLoadFailure } from '../../app/utils/fetch-error'

for (const statusCode of [429, 500, 502, 503, 504]) assert.ok(isLoadFailure({ statusCode }), `${statusCode} es una falla`)
assert.ok(isLoadFailure(new Error('network')), 'una falla de red no trae código')
for (const statusCode of [400, 401, 403, 404, 410]) assert.equal(isLoadFailure({ statusCode }), false, `${statusCode} es una respuesta`)
assert.equal(isLoadFailure(null), false)
assert.equal(isLoadFailure(undefined), false)

const app = join(__dirname, '../../app')
assert.match(readFileSync(join(app, 'layouts/default.vue'), 'utf8'), /<LoadErrorNotice \/>\s*<slot \/>/)

// El panel de error es uno solo: nadie lo vuelve a armar a mano.
for (const entry of readdirSync(join(app, 'pages'), { recursive: true, encoding: 'utf8' })) {
  if (!entry.endsWith('.vue')) continue
  assert.doesNotMatch(readFileSync(join(app, 'pages', entry), 'utf8'), /errors\.generic\.title/, `${entry} usa <LoadError />`)
}

// Ningún texto le habla al lector de tareas internas.
for (const locale of ['es', 'en']) {
  assert.doesNotMatch(readFileSync(join(app, `i18n/locales/${locale}.json`), 'utf8'), /corré el job|run the [\w-]+ job|(?:load|refresh)-[a-z]+-[a-z]+/i, locale)
}

console.log('load-error: ok')
