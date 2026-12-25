/**
 * `/api/buyers/{id}` no inventa datos.
 *
 * Hasta el 25-12-2026 publicaba `firstContractDate: 2012-01-01` y `lastContractDate: 2026-12-31`,
 * armadas con el año: la última compra quedaba en el futuro. También declaraba un desglose
 * (`analytics`) y una paginación que nunca tuvieron datos.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const APP = join(__dirname, '../../app')
const route = readFileSync(join(APP, 'server/api/buyers/[id].get.ts'), 'utf8')
const docs = readFileSync(join(APP, 'server/utils/openapi.ts'), 'utf8')

assert.doesNotMatch(route, /-(01-01|12-31)`/, 'ninguna fecha se arma con el año')
assert.match(route, /lastContractDate: isoDay\(buyerPattern\.lastAwardAt\)/)
assert.match(route, /'amount\.primaryAmount': \{ \$gt: 0 \}/, 'la primera fecha usa la misma base que la última')
assert.match(route, /isTimeLimitError\(error\)\) return null/, 'una consulta lenta no tira la ficha')
assert.doesNotMatch(route, /analytics:|pagination:/, 'sin bloques que siempre vienen vacíos')
const detail = docs.slice(docs.indexOf('      BuyerDetail: {'), docs.indexOf('      Anomaly: {'))
assert.ok(detail.includes('lastContractDate') && !detail.includes('analytics'), 'la documentación dice lo que la API devuelve')
const operation = docs.slice(docs.indexOf("'/api/buyers/{id}'"), docs.indexOf("'/api/analytics/anomalies'"))
assert.doesNotMatch(operation, /paginationParams/, 'la ficha no se pagina')

console.log('buyer-api: ok')
