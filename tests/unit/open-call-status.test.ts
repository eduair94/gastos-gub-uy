/**
 * Un llamado vencido dice que cerró.
 *
 * El 24-12-2026 la ficha de un llamado que cerró el 8 de diciembre decía «Abierto» y «Cierra 8 dic.».
 */
import assert from 'node:assert/strict'
import { callStatus, isCallPast } from '../../app/utils/open-call-status'

// Son las 12:40 en Montevideo. La fuente escribe la hora local con sufijo Z.
const now = new Date('2026-12-24T15:40:00Z')
const call = (status: string | undefined, endDate?: string | null) => ({ ...(status ? { status } : {}), tenderPeriod: { endDate: endDate ?? null } })

assert.equal(isCallPast(call('open', '2026-12-24T12:00:00.000Z'), now), true)
assert.equal(isCallPast(call('open', '2026-12-24T13:00:00.000Z'), now), false, 'cierra en 20 minutos')
assert.equal(isCallPast(call('open', null), now), false, 'sin fecha no se afirma')

assert.equal(callStatus(call('open', '2026-12-08T12:00:00.000Z'), now).key, 'llamados.statusClosed')
assert.equal(callStatus(call('amended', '2026-12-08T12:00:00.000Z'), now).key, 'llamados.statusClosed')
assert.equal(callStatus(call('awarded', '2026-12-08T12:00:00.000Z'), now).key, 'llamados.statusAwarded')
assert.equal(callStatus(call('cancelled', '2026-12-30T12:00:00.000Z'), now).key, 'llamados.statusCancelled')
assert.equal(callStatus(call('amended', '2026-12-30T12:00:00.000Z'), now).key, 'llamados.statusAmended')
assert.equal(callStatus(call(undefined), now).key, 'llamados.statusOpen')
assert.equal(callStatus(call('algo-nuevo'), now).key, 'llamados.statusOpen')

console.log('open-call-status: ok')
