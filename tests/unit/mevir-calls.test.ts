/**
 * Los llamados de MEVIR salen de la lista que manda el lector con la forma de un llamado del feed.
 *
 * La lista es del 29-12-2026.
 * Run: npx tsx tests/unit/mevir-calls.test.ts
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { mevirFileUrl, readMevirFeed, wantedFiles, type MevirCall } from '../../shared/open-calls/mevir-feed'
import { summarizableDocuments } from '../../shared/services/pliego-extractor'
import { callSubject } from '../../shared/utils/call-subject'
import { callSourceUrl } from '../../shared/utils/ocid'
import { parseMevirCall, splitHeading } from '../../src/jobs/open-calls/mevir/parse'
import { syncMevirCalls } from '../../src/jobs/open-calls/mevir/sync'
import { isAlertBacklog } from '../../src/jobs/open-calls/backlog'
import type { SourceStore, StoredCall } from '../../src/jobs/open-calls/source-store'

const payload = JSON.parse(readFileSync(path.join(__dirname, '../fixtures/mevir/list.json'), 'utf8'))
const now = new Date('2026-12-29T20:00:00Z')
const calls = readMevirFeed(payload)
const byId = (id: string): MevirCall => calls.find(c => c.id === id)!
const parsed = (id: string, at = now) => parseMevirCall(byId(id), at)

// La lista
assert.equal(calls.length, 8)
assert.equal(byId('1318').deadline, '2027-01-29T09:30:00')
for (const wrong of [null, 'x', {}, { formLlamadoProveedor: {} }, { formLlamadoProveedor: { llamados: 'x' } }, { formLlamadoProveedor: { llamados: [null, 3, { id: '../1' }] } }]) {
  assert.deepEqual(readMevirFeed(wrong), [])
}
const [hostile] = readMevirFeed({ formLlamadoProveedor: { llamados: [{ id: '1', rubro: 'x', estado: 'ABIERTO', fechaEntregaPropuesta: '2027-01-01T00:00:00-03:00', archivos: [{ uuid: '../../x', mime: 'application/pdf' }, { uuid: { $ne: null } }] }] } })
assert.deepEqual(hostile!.files, [], 'un uuid que no es un uuid no arma una dirección')

// El título y el aviso
assert.deepEqual(splitHeading('CP O0227 Máquinas '), { title: 'CP O0227 Máquinas' })
assert.deepEqual(splitHeading('CP S6026 - Material sanitario "ATENCIÓN: CAMBIO FECHA APERTURA"'), { title: 'CP S6026 - Material sanitario', notice: 'ATENCIÓN: CAMBIO FECHA APERTURA' })
assert.equal(splitHeading(byId('1274').heading).notice, 'CAMBIOS EN EL PLIEGO PARTICULAR, FAVOR DESCARGARLO NUEVAMENTE')
assert.equal(splitHeading('"Todo entre comillas"').title, '"Todo entre comillas"')
for (const whole of ['CP S1 - Suministro de caño 2" para Mendoza', 'CP O0327 - Construcción "Programa Vivienda" en Salto']) {
  assert.deepEqual(splitHeading(whole), { title: whole }, 'una pulgada o un nombre no son un aviso')
}

// Un llamado
const eps = parsed('1318')
assert.equal(eps.compraId, 'mevir-1318')
assert.equal(callSubject(eps), 'CP S0227 - Placas de poliestireno expandido')
assert.equal(eps.tenderPeriod!.endDate!.toISOString(), '2027-01-29T09:30:00.000Z', 'la hora de Uruguay, escrita como el feed')
assert.equal(eps.publishDate!.toISOString(), '2026-12-28T00:00:00.000Z')
assert.equal(eps.status, 'open')
assert.equal(callSourceUrl(eps), 'https://apps.mevir.org.uy/llamados/proveedores/llamado/1318')
assert.equal(eps.documents[0]!.title, 'CP S0227 - Placas de poliestireno expandido', 'el pliego va primero')
assert.equal(eps.documents[0]!.url, mevirFileUrl('6c410354-0ceb-4132-ac22-0f96b2164ca1'))
assert.ok(eps.searchText.includes('poliestireno'))
assert.deepEqual(eps.documents.map(d => d.documentType), ['biddingDocuments', ...Array(4).fill('submissionDocuments')])
assert.deepEqual(summarizableDocuments({ source: 'mevir', documents: eps.documents.slice(1).concat({ url: 'https://x/p.zip', format: 'application/zip', documentType: 'biddingDocuments' }) }), [], 'un formulario no es el pliego')
assert.match(eps.description!, /^Lugar: Central\. Entrega de ofertas: Paraguay 1321/)
const clarified = parsed('1317')
assert.equal(clarified.status, 'clarification')
assert.deepEqual(clarified.documents.filter(d => d.documentType === 'clarifications').map(d => d.title), ['Sitracita Salto - Aclaracion 1'])
assert.equal(parsed('1309').status, 'closed', 'MEVIR lo deja ABIERTO después del plazo')
assert.equal(parsed('1307').status, 'cancelled', '«Se deja sin efecto»')
assert.equal(parsed('1293').status, 'awarded')
assert.equal(parseMevirCall({ ...byId('1274'), state: 'ABIERTO' }, new Date('2026-09-20T12:00:00Z')).status, 'amended')
assert.equal(parseMevirCall({ ...byId('1318'), state: 'CERRADO' }, now).status, 'closed', 'cerrado antes del plazo')

// Los archivos que faltan
const clock = '2026-12-29T17:00:00'
const wanted = wantedFiles(calls, new Set(), clock)
assert.equal(wanted[0], '6c410354-0ceb-4132-ac22-0f96b2164ca1', 'primero el pliego')
assert.equal(wanted.length, 15)
const closedFiles = new Set(['1309', '1307', '1302', '1293', '1274'].flatMap(id => byId(id).files.map(f => f.uuid)))
const openOnly = new Set(calls.filter(c => c.id === '1318' || c.id === '1317' || c.id === '1315').flatMap(c => c.files.map(f => f.uuid)))
assert.ok(wanted.every(uuid => openOnly.has(uuid) || !closedFiles.has(uuid)))
assert.ok(!wanted.includes(byId('1317').files.find(f => f.mime.includes('zip'))!.uuid), 'un ZIP no se lee')
assert.ok(!wantedFiles(calls, new Set(wanted), clock).some(uuid => wanted.includes(uuid)))

function memoryStore(rows: StoredCall[]): SourceStore & { rows: Map<string, StoredCall> } {
  const map = new Map(rows.map(r => [r.compraId, r]))
  return {
    rows: map,
    stored: async () => [...map.values()].map(r => ({ ...r })),
    save: async (c, at) => {
      const isNew = !map.has(c.compraId)
      map.set(c.compraId, { compraId: c.compraId, status: c.status, tenderPeriod: c.tenderPeriod, lastSyncedAt: at, firstSeenAt: map.get(c.compraId)?.firstSeenAt ?? at })
      return isNew
    },
    close: async (ids) => { for (const id of ids) map.get(id)!.status = 'closed' },
  }
}

async function main() {
  const reading = async () => ({ calls, fetchedAt: new Date(now.getTime() - 600_000) })
  const longAgo = new Date('2026-06-01T12:00:00Z')
  const past = { endDate: new Date('2026-12-20T09:30:00Z') }
  const future = { endDate: new Date('2027-02-20T09:30:00Z') }

  // La primera corrida trae los abiertos y avisa sólo de los recién publicados.
  assert.deepEqual((await syncMevirCalls({ now, reading, store: memoryStore([]) })).newlyOpenedCompraIds, ['mevir-1318', 'mevir-1317'])

  const store = memoryStore([
    { compraId: 'mevir-1307', status: 'open', tenderPeriod: future },
    { compraId: 'mevir-900', status: 'open', tenderPeriod: past, firstSeenAt: longAgo },
    { compraId: 'mevir-901', status: 'open', tenderPeriod: future },
  ])
  const first = await syncMevirCalls({ now, reading, store })
  assert.deepEqual([first.saved, first.inserted, first.closed], [4, 3, 2])
  assert.deepEqual(first.newlyOpenedCompraIds, ['mevir-1318', 'mevir-1317', 'mevir-1315'], 'con MEVIR ya leído, lo que no estaba es nuevo')
  assert.equal(store.rows.get('mevir-1307')!.status, 'cancelled')
  assert.equal(store.rows.get('mevir-900')!.status, 'closed')
  assert.equal(store.rows.get('mevir-901')!.status, 'open', 'no figurar entre los últimos cien no es estar cerrado')
  assert.ok(!store.rows.has('mevir-1293'), 'lo terminado antes de conocerlo no entra')
  const second = await syncMevirCalls({ now, reading, store })
  assert.deepEqual([second.inserted, second.closed, second.newlyOpenedCompraIds.length], [0, 0, 0])

  // El lector estuvo apagado una semana: lo publicado mientras tanto se avisa.
  const later = new Date(now.getTime() + 7 * 86_400_000)
  // La primera corrida quedó a medias: lo viejo que faltó tampoco se avisa en la segunda.
  const half = memoryStore([{ compraId: 'mevir-901', status: 'open', tenderPeriod: future, firstSeenAt: now }])
  assert.deepEqual((await syncMevirCalls({ now, reading, store: half })).newlyOpenedCompraIds, ['mevir-1318', 'mevir-1317'])
  const back = await syncMevirCalls({ now: later, reading: async () => ({ calls, fetchedAt: later }), store: memoryStore([{ compraId: 'mevir-901', status: 'open', tenderPeriod: future, firstSeenAt: longAgo }]) })
  assert.deepEqual(back.newlyOpenedCompraIds, ['mevir-1318', 'mevir-1317', 'mevir-1315'])
  assert.equal(isAlertBacklog({ compraId: 'mevir-1', source: 'mevir', publishDate: new Date('2020-01-01'), alertBacklog: false }, now), false)

  // Sin lista, o con una vieja, sólo se cierra lo vencido.
  for (const old of [async () => null, async () => ({ calls, fetchedAt: new Date(now.getTime() - 25 * 3_600_000) })]) {
    const silent = memoryStore([{ compraId: 'mevir-900', status: 'open', tenderPeriod: past }])
    const run = await syncMevirCalls({ now, reading: old, store: silent })
    assert.deepEqual([run.saved, run.closed, silent.rows.size], [0, 1, 1])
  }

  // La base falla en el segundo: el primero conserva su alerta.
  const failing = memoryStore([])
  const { save } = failing
  let saves = 0
  failing.save = async (c, at) => { if (++saves > 1) throw new Error('mongo'); return save(c, at) }
  assert.deepEqual((await syncMevirCalls({ now, reading, store: failing })).newlyOpenedCompraIds, ['mevir-1318'])

  console.log('mevir-calls.test.ts OK')
  process.exit(0)
}
main().catch((error) => { console.error(error); process.exit(1) })
