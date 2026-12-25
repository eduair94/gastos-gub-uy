/**
 * Los filtros y la salud de un webhook.
 *
 * Hasta el 24-12-2026 un webhook de licitaciones sin filtros no entregaba nada, un filtro que el evento
 * no entiende se ignoraba en silencio, y quince entregas fallidas en un minuto lo apagaban para siempre.
 */
import assert from 'node:assert/strict'
import { callMatchesFilters, watchMatchesCall } from '../../shared/matching/match'
import { filtersForEvents, parseWebhookFilters, WEBHOOK_EVENTS } from '../../shared/webhooks/filters'
import { afterFailure, DISABLE_AFTER_FAILURES, DISABLE_AFTER_MS, WEBHOOK_HEALTHY } from '../../shared/webhooks/health'

const call = { classificationSet: ['F2', '123'], searchText: 'compra de aditivos', buyerId: '5-1', estimatedValue: undefined }

// Sin filtros llega todo. Una alerta vacía, en cambio, no pide nada.
assert.equal(callMatchesFilters({}, call), true)
assert.equal(callMatchesFilters({ minAmount: 1000 }, call), true, 'un llamado sin monto no se descarta')
assert.equal(callMatchesFilters({ minAmount: 1000 }, { ...call, estimatedValue: 10 }), false)
assert.equal(watchMatchesCall({ categories: [], keywords: [], keywordMode: 'any', buyers: [] }, call), null)
assert.equal(callMatchesFilters({ keywords: ['aditivo'] }, call), true)
assert.equal(callMatchesFilters({ keywords: ['nafta'] }, call), false)
assert.equal(callMatchesFilters({ categories: ['F2'], buyers: ['9-9'] }, call), false)
assert.equal(callMatchesFilters({ buyers: ['5-1'] }, call), true)

// Cada evento acepta sus filtros y rechaza los ajenos: ignorarlos mandaría todo.
assert.deepEqual(parseWebhookFilters({ categories: ['F2'], minAmount: 5 }, ['tender.matched']), { categories: ['F2'], minAmount: 5 })
assert.deepEqual(parseWebhookFilters({ minZ: 6, severity: 'high' }, ['anomaly.detected']), { minZ: 6, severity: 'high' })
assert.deepEqual(parseWebhookFilters({ supplierId: '210002980010' }, ['award.created']), { supplierId: '210002980010' })
assert.throws(() => parseWebhookFilters({ categories: ['F2'] }, ['award.created']), /categories no se aplica a award\.created/)
assert.throws(() => parseWebhookFilters({ keywords: ['x'] }, ['tender.matched', 'award.created']), /award\.created/)
assert.deepEqual(parseWebhookFilters({ minAmount: 1 }, WEBHOOK_EVENTS), { minAmount: 1 })
assert.deepEqual(filtersForEvents(WEBHOOK_EVENTS), ['minAmount'])
assert.deepEqual(filtersForEvents([]), [])

// Un valor mal escrito es un error. Un campo vacío del formulario es «sin filtro».
for (const bad of [{ minAmount: '1000' }, { minAmount: -1 }, { minAmount: Number.NaN }, { categories: 'F2' }, { categories: [1] },
  { categories: Array(101).fill('x') }, { buyers: [''] }, { otra: 1 }, { constructor: 1 }, [], 'x']) {
  assert.throws(() => parseWebhookFilters(bad, ['tender.matched']), Error, JSON.stringify(bad))
}
assert.throws(() => parseWebhookFilters({ severity: 'grave' }, ['anomaly.detected']), /low, medium, high, critical/)
for (const none of [undefined, null, {}, { categories: [], minAmount: null }]) assert.equal(parseWebhookFilters(none, ['tender.matched']), undefined)

// Una suscripción se apaga con muchas fallas Y un día entero sin contestar.
const start = new Date('2026-12-24T12:00:00Z')
type State = { failureCount: number, failingSince?: Date | undefined, active?: boolean }
let state: State = { failureCount: 0 }
for (let i = 0; i < 200; i++) state = afterFailure(state, new Date(start.getTime() + i * 1000))
assert.equal(state.active, true, '200 fallas en tres minutos no la apagan')
assert.equal(state.failingSince?.getTime(), start.getTime(), 'la racha empieza en la primera falla')
const later = new Date(start.getTime() + DISABLE_AFTER_MS)
assert.equal(afterFailure(state, later).active, false)
assert.equal(afterFailure({ failureCount: DISABLE_AFTER_FAILURES - 2, failingSince: start }, later).active, true, 'pocas fallas en un día tampoco')
assert.deepEqual(WEBHOOK_HEALTHY, { $set: { active: true, failureCount: 0 }, $unset: { failingSince: '' } })

console.log('webhook-filters: ok')
