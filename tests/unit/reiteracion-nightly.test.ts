/**
 * La cadena del gasto reiterado: leer el documento, armar la ficha, avisar en la nota diaria.
 * Run: npx tsx tests/unit/reiteracion-nightly.test.ts
 *
 * QUÉ PROTEGE. El lector corrió una sola vez, el 16-08-2026. El 25-12-2026 había 932 compras de 2026 sin
 * leer, y las fichas citaban $ 708,9 millones por una compra de $ 2,3 millones.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const cron = readFileSync('src/cronserver.ts', 'utf8')
const reader = cron.indexOf('runJobProcess("jobs/fetch-reiteracion-docs"')
const tribunal = cron.indexOf('tcrExpression = "20 4 * * *"')
assert.ok(tribunal > -1 && reader > tribunal, 'el lector corre cada noche a las 04:20')
assert.ok(reader < cron.indexOf('derivedCasosExpression = "10 5 * * *"'), 'y antes del armador de fichas')

// Un rechazo del sitio no es un documento leído: guardarlo impide volver a pedirlo.
const job = readFileSync('src/jobs/fetch-reiteracion-docs.ts', 'utf8')
assert.match(job, /if \(!body && !notFound\) \{\s*unread\+\+\s*continue/)
assert.match(job, /await portal\.get\(t\.url\)/, 'un portal caído corta la corrida: 400 esperas de 30 s son tres horas')
assert.doesNotMatch(job, /\bfetch\(/, 'pide por el lector común, que corta ante rechazos seguidos')

// «Nueva» es la compra, no la lectura.
const leads = readFileSync('src/jobs/lib/daily-leads.ts', 'utf8')
const lane = leads.slice(leads.indexOf('function leadsReiteracionNueva'))
assert.match(lane.slice(0, 1200), /r\.awardedAt >= since/)
assert.match(readFileSync('src/jobs/lib/reiterated-amounts.ts', 'utf8'), /\$max: '\$awards\.date'/, 'la fecha es la de la adjudicación')

const freshness = readFileSync('scripts/check-freshness.ts', 'utf8')
for (const name of ['derived_casos', 'reiteracion_docs']) assert.ok(freshness.includes(`"${name}"`), `${name} se vigila`)

console.log('reiteracion-nightly: OK')
