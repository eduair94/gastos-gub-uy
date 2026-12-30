/**
 * Los llamados de la CND salen de su sitio con la forma de un llamado del feed.
 *
 * Las páginas son del 29-12-2026.
 * Run: npx tsx tests/unit/cnd-calls.test.ts
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { callSubject } from '../../shared/utils/call-subject'
import { callSourceUrl } from '../../shared/utils/ocid'
import { summarizableDocuments } from '../../shared/services/pliego-extractor'
import { isAlertBacklog } from '../../src/jobs/open-calls/backlog'
import { CND_ORIGIN, cndDate, isPersonalHiring, parseCndCall, parseCndList } from '../../src/jobs/open-calls/cnd/parse'
import { biddable, needsReading, syncCndCalls } from '../../src/jobs/open-calls/cnd/sync'
import type { SourceStore, StoredCall } from '../../src/jobs/open-calls/source-store'
import type { SiteReader } from '../../src/jobs/lib/comprasestatales-reader'

const page = (name: string) => readFileSync(path.join(__dirname, '../fixtures/cnd', name), 'utf8')
const now = new Date('2026-12-29T20:00:00Z')
const iso = (date: Date | undefined) => date?.toISOString()

// Fecha: la hora de Uruguay, escrita como el feed
assert.equal(iso(cndDate('Vie, 08/01/2027 - 11:00')), '2027-01-08T11:00:00.000Z')
assert.equal(iso(cndDate('Jue, 10/12/2026')), '2026-12-10T00:00:00.000Z')
assert.equal(cndDate('-'), undefined)
assert.equal(cndDate('45/13/2026 - 11:00'), undefined)

// Listas
const online = parseCndList(page('list-online.html'))
assert.equal(online.length, 3)
assert.equal(iso(online[0]!.endDate), '2027-03-15T11:00:00.000Z', 'el atributo datetime trae «00Z»')
assert.equal(online[0]!.url, `${CND_ORIGIN}/es/llamado-a-ofertas-11-2026-fisu`)
assert.deepEqual(online.map(e => e.finished), [false, false, false])
assert.deepEqual(parseCndList(page('list-online-results.html')).map(e => e.finished), [false, true])
assert.ok(parseCndList(page('list-other-closed.html')).every(e => e.finished), 'dice «cerrado»')
const other = parseCndList(page('list-other.html'))
assert.equal(iso(other[0]!.endDate), '2027-01-11T17:00:00.000Z')
assert.throws(() => parseCndList('<html><body>Error 503</body></html>'), /no trae llamados legibles/,
  'un sitio caído no es una lista vacía')
assert.throws(() => parseCndList('<table><tbody><tr><td><a href="https://otro.uy/x">x</a></td></tr></tbody></table>'), /1 filas/)

// Personas y empresas: títulos reales
const people = [
  'Llamado 9210/2026 - Arquitecta/o perfil Gestión de Proyectos para trabajo en territorio - FISU',
  'Llamado 9209/2026 - Licenciada/o en Trabajo Social/Asistente Social para trabajo en territorio - FISU',
  '9172/2026 - Coordinador/a de Proyecto para trabajo con coejecutor Intendencia de Montevideo - FISU',
  'Llamado 16 - Consultor/a - Abogado / Escribano Público',
  'Llamado 17 - Consultor Ley GAPIIA – Cr. Público / Lic. Administración / Economista',
  'Llamado 68 – Coordinador Referente Departamental en Salud Mental y Drogas',
  'Llamado 69 – Técnico Departamental en Salud Mental y Drogas',
  'Llamado N° 7/2026 – Ingeniero Agrimensor',
  'Llamado N° 02/2026 - Perfil Ingeniero Civil',
  'Llamado N° 3/2026 – Ayudante UTU / Idóneo para obras de carreteras y puentes',
  'Llamado N° 1/2026 – Llamado a Profesional Universitario para apoyo a la supervisión de los contratos',
  'Llamado 8654/2026 - Especialista Ambiental - FISU',
  'Llamado 02/26 – Servicios Profesionales – Abogado/a',
  'Llamado 05/2026 – Contratación Técnico',
  'Llamado  37  – Técnico soporte Informático',
  'Llamado N° 1/2026 Contratación de Licenciados de Psicología',
  'Llamado N° 2/2026 Contratación de Licenciado en Psicología y/o Licenciado en Trabajo Social',
  'Llamado Nº 03/2026 – Convenio MVOT 2026 - Profesional Médico especializado en salud ocupacional',
  'Llamado n.º 01/2026 – Convenio MVOT 2026 - Técnico especializado en salud ocupacional',
  'TDR 01/2026 – Sobrestantes Maldonado',
  'Ref. 7230/2026 - Licenciado/a en Trabajo Social para trabajo en territorio',
  'Ref. 7229/2026 - Arquitecta/o para trabajo en territorio',
  'Ref. 6565/2026 - Profesional de la Arquitectura',
  'Ref. 7174/2026 Contador/a',
  'Llamado 9/2026 - Trabajador/a Social',
]
const companies = [
  'Llamado 39 – Consultora Sistema de Medición Continúa de satisfacción de usuarios SNIS',
  'Llamado PPAA TA-ESPG/01: Consultoría para elaborar el Manual de implementación',
  'Llamado PPF 102 – 08: Firma consultora para la evaluación, recomendación y diseño',
  'Llamado 01/2026 Consultorías en estudios de preinversión',
  'BID | Avisos de adquisiciones | Otros llamados',
  'Llamado Nº20/2026– Jardinería y limpieza',
  'Llamado N°17/2026 – Compra de Mobiliario',
  'Llamado 21.2026: Liceo 2 Piriápolis, Maldonado',
  'Llamado N° 04/2026 – H9',
  'Llamado 06/2026 - Servicios Operativos',
  'Llamado 7/2026 - Contadores de agua',
  'Llamado 8/2026 - Ingeniería de detalle del puente',
  'Llamado Nº 03 / 2026 – Servicios de limpieza eventual',
  'Llamado n.º 01/2026 – Convenio MIDES',
  'Llamado 65 – Contratación de servicios especializados para el diseño e implementación de capacitaciones',
  'Llamado 64 – Llamado Agencias de publicidad – Servicios de comunicación en salud',
  'Llamado a ofertas n° 08/2026 – FISU: llamado a consultora para la elaboración de proyecto de infraestructura',
  'Llamado PPF 102 - 02: Firma consultora con experiencia en hidrometeorología',
]
for (const title of people) assert.equal(isPersonalHiring(title), true, title)
for (const title of companies) assert.equal(isPersonalHiring(title), false, title)

// Ficha
const url = `${CND_ORIGIN}/es/llamado-17-2026-fideicomiso-anep`
const call = parseCndCall(page('call-3294.html'), url, now)!
assert.equal(call.compraId, 'cnd-3294')
assert.equal(call.ocid, undefined, 'no inventa un ocid')
assert.equal(callSourceUrl(call), url)
assert.equal(callSourceUrl({ ocid: 'ocds-yfs5dr-1352393' }), 'https://www.comprasestatales.gub.uy/consultas/detalle/mostrar-llamado/1/id/1352393')
assert.equal(callSubject(call), 'Llamado N°17/2026 – Compra de Mobiliario')
assert.match(call.description!, /^El objeto de este Llamado es la adquisición de mobiliario/)
assert.equal(iso(call.tenderPeriod?.endDate), '2027-01-08T11:00:00.000Z')
assert.equal(iso(call.publishDate), '2026-12-10T00:00:00.000Z')
assert.equal(call.status, 'amended', 'tiene dos enmiendas')
assert.equal(call.procuringEntity.name, 'Fideicomiso ANEP')
assert.deepEqual(call.contact, { email: 'llamado17-2026-fideicomiso-anep@cnd.org.uy' })
assert.deepEqual(call.documents.map(d => [d.title, d.format, d.documentType]), [
  ['Pliego', 'application/zip', 'biddingDocuments'],
  ['Enmienda 01', 'application/zip', 'clarifications'],
  ['Enmienda 02', 'application/pdf', 'clarifications'],
])
assert.ok(call.searchText.includes('mobiliario') && call.searchText.includes('fideicomiso anep'))
assert.equal(parseCndCall(page('call-3294.html'), url, new Date('2027-01-08T13:59:00Z'))!.status, 'amended', 'las 10:59 de Montevideo')
assert.equal(parseCndCall(page('call-3294.html'), url, new Date('2027-01-08T14:01:00Z'))!.status, 'closed', 'las 11:01 de Montevideo')

const road = parseCndCall(page('call-3297.html'), url, now)!
assert.match(callSubject(road), /^H9\. La remoción y reposición de pavimentos/, '«H9» no dice qué se compra')
assert.equal(parseCndCall(page('call-3300.html'), url, now)!.procurementMethodDetails, 'Pedido de Precios')
assert.equal(parseCndCall('<html><body>Acceso denegado</body></html>', url, now), null)
assert.deepEqual(parseCndCall(page('call-3300.html').replaceAll('https://llamados.cnd.org.uy/', 'https://otro.uy/'), url, now)!.documents, [],
  'sólo enlaza archivos del propio sitio')

// De qué documentos sale el resumen
const zip = { url: 'https://x/p.zip', format: 'application/zip', documentType: 'biddingDocuments' }
const pdf = { url: 'https://x/p.pdf', format: 'application/pdf', documentType: 'biddingDocuments' }
const amendment = { url: 'https://x/e.pdf', format: 'application/pdf', documentType: 'clarifications' }
assert.deepEqual(summarizableDocuments({ source: 'cnd', documents: [zip, amendment] }), [], 'una enmienda no es el pliego')
assert.deepEqual(summarizableDocuments({ source: 'cnd', documents: [zip, pdf, amendment] }), [pdf, amendment])
assert.deepEqual(summarizableDocuments({ source: 'cnd', documents: [amendment] }), [amendment])
assert.deepEqual(summarizableDocuments({ documents: [zip, amendment] }), [amendment], 'el feed sigue igual')
assert.deepEqual(summarizableDocuments({ source: 'cnd' }), [])

// Qué se lee
assert.deepEqual(biddable([...online, ...other, ...online], now).map(e => e.title.slice(0, 24)),
  ['Llamado público a oferta', 'Llamado N°17/2026 – Comp', 'Llamado N° 11/2026 - Adq', 'Llamado 39 – Consultora '])
const entry = online[0]!
const fresh: StoredCall = { compraId: 'cnd-1', status: 'open', tenderPeriod: { endDate: entry.endDate }, lastSyncedAt: new Date(now.getTime() - 3_600_000) }
assert.equal(needsReading(entry.endDate, undefined, now), true)
assert.equal(needsReading(entry.endDate, fresh, now), false)
assert.equal(needsReading(undefined, fresh, now), false, 'salió de las listas hace menos de seis horas')
assert.equal(needsReading(entry.endDate, { ...fresh, tenderPeriod: { endDate: new Date(0) } }, now), true, 'cambió el plazo')
assert.equal(needsReading(entry.endDate, { ...fresh, lastSyncedAt: new Date(now.getTime() - 7 * 3_600_000) }, now), true, 'puede tener una enmienda')

// Alerta: sólo lo publicado en los últimos tres días
assert.equal(isAlertBacklog({ compraId: 'cnd-1', source: 'cnd', publishDate: new Date('2026-12-10') }, now), true)
assert.equal(isAlertBacklog({ compraId: 'cnd-1', source: 'cnd', publishDate: new Date('2026-12-28') }, now), false)

// Sincronización
function memoryStore(rows: StoredCall[]): SourceStore & { rows: Map<string, StoredCall> } {
  const map = new Map(rows.map(r => [r.compraId, r]))
  return {
    rows: map,
    stored: async () => [...map.values()].map(r => ({ ...r })),
    save: async (c, at) => {
      const isNew = !map.has(c.compraId)
      map.set(c.compraId, { compraId: c.compraId, sourceUrl: c.sourceUrl, status: c.status, tenderPeriod: c.tenderPeriod, lastSyncedAt: at })
      return isNew
    },
    close: async (ids) => { for (const id of ids) map.get(id)!.status = 'closed' },
  }
}
const asked: string[] = []
const site: SiteReader = async (address) => {
  asked.push(address)
  const { pathname } = new URL(address)
  const found = (html: string) => ({ body: Buffer.from(html), notFound: false })
  if (pathname === '/es/llamados-a-ofertas-en-linea') return found(page('list-online.html') + page('list-online-results.html'))
  if (pathname === '/es/otros-llamados') return found(page('list-other-closed.html'))
  if (pathname.includes('17-2026')) return found(page('call-3294.html'))
  if (pathname.includes('11-2026-fisu')) return found(page('call-3297.html').replace('25/01/2027 - 11:00', '15/03/2027 - 11:00'))
  return { body: null, notFound: true }
}

async function main() {
  const future = { endDate: new Date('2027-02-01T11:00:00Z') }
  const store = memoryStore([
    { compraId: 'cnd-expired', status: 'open', sourceUrl: `${CND_ORIGIN}/es/vencido`, tenderPeriod: { endDate: new Date('2026-12-20T11:00:00Z') } },
    { compraId: 'cnd-removed', status: 'open', sourceUrl: `${CND_ORIGIN}/es/quitado`, tenderPeriod: future },
  ])
  const first = await syncCndCalls({ now, read: site, store, pauseMs: 0 })
  assert.deepEqual([first.read, first.inserted, first.closed], [2, 2, 2])
  assert.equal(store.rows.get('cnd-expired')!.status, 'closed')
  assert.equal(store.rows.get('cnd-removed')!.status, 'closed', 'el sitio contestó 404')
  assert.equal(store.rows.get('cnd-3294')!.status, 'amended')

  asked.length = 0
  const second = await syncCndCalls({ now: new Date(now.getTime() + 3_600_000), read: site, store, pauseMs: 0 })
  assert.deepEqual([second.read, second.inserted, second.closed, second.newlyOpenedCompraIds.length], [0, 0, 0, 0])
  assert.equal(asked.length, 8, 'una hora después sólo lee las listas')

  // El sitio no contesta: lo vencido se cierra y lo vigente queda.
  const down = memoryStore([
    { compraId: 'cnd-expired', status: 'open', sourceUrl: `${CND_ORIGIN}/es/vencido`, tenderPeriod: { endDate: new Date('2026-12-20T11:00:00Z') } },
    { compraId: 'cnd-live', status: 'open', sourceUrl: `${CND_ORIGIN}/es/vigente`, tenderPeriod: future },
  ])
  await assert.rejects(syncCndCalls({ now, read: async () => ({ body: null, notFound: false }), store: down, pauseMs: 0 }), /no se pudo leer/)
  assert.deepEqual([...down.rows.values()].map(r => r.status), ['closed', 'open'])

  // Recién publicado: se avisa una vez.
  const early = await syncCndCalls({ now: new Date('2026-12-11T12:00:00Z'), read: site, store: memoryStore([]), pauseMs: 0 })
  assert.ok(early.newlyOpenedCompraIds.includes('cnd-3294'))

  // El sitio se cae después de la primera ficha: la alerta de lo ya guardado sale igual.
  const december = new Date('2026-12-11T12:00:00Z')
  const broken = (from: number): SiteReader => {
    let pages = 0
    return async (address) => {
      const isCall = !/ofertas-en-linea|otros-llamados/.test(address)
      if (isCall && ++pages > from) throw new Error('ECONNRESET')
      return site(address)
    }
  }
  const partial = await syncCndCalls({ now: december, read: broken(1), store: memoryStore([]), pauseMs: 0 })
  assert.deepEqual([partial.read, partial.inserted, partial.newlyOpenedCompraIds.length], [1, 1, 1])
  const failing = memoryStore([])
  const { save } = failing
  let saves = 0
  failing.save = async (c, at) => { if (++saves > 1) throw new Error('mongo'); return save(c, at) }
  assert.equal((await syncCndCalls({ now: december, read: site, store: failing, pauseMs: 0 })).inserted, 1, 'la base falla en la segunda')

  // Tres fallas seguidas cortan la corrida. Una falla de lectura no cierra nada.
  const old = new Date(now.getTime() - 7 * 3_600_000)
  const many = memoryStore([1, 2, 3, 4, 5].map(n => ({
    compraId: `cnd-${n}`, status: 'open' as const, sourceUrl: `${CND_ORIGIN}/es/${n}`, tenderPeriod: future, lastSyncedAt: old,
  })))
  const lines: string[] = []
  const cut = await syncCndCalls({ now, read: broken(0), store: many, pauseMs: 0, log: m => lines.push(m) })
  assert.deepEqual([cut.read, cut.closed], [0, 0])
  assert.equal(lines.filter(m => m.includes('ECONNRESET')).length, 3)

  // Salió de las listas: se lee cada seis horas y se guarda. Con un resultado se cierra sin leerlo.
  const finishedUrl = parseCndList(page('list-online-results.html')).find(e => e.finished)!.url
  const unlisted = memoryStore([
    { compraId: 'cnd-3300', status: 'open', sourceUrl: `${CND_ORIGIN}/es/fuera-de-lista`, tenderPeriod: future, lastSyncedAt: old },
    { compraId: 'cnd-recent', status: 'open', sourceUrl: `${CND_ORIGIN}/es/reciente`, tenderPeriod: future, lastSyncedAt: new Date(now.getTime() - 3_600_000) },
    { compraId: 'cnd-result', status: 'open', sourceUrl: finishedUrl, tenderPeriod: future, lastSyncedAt: old },
  ])
  asked.length = 0
  const moved: SiteReader = async address => address.endsWith('/fuera-de-lista')
    ? { body: Buffer.from(page('call-3300.html')), notFound: false }
    : site(address)
  await syncCndCalls({ now, read: moved, store: unlisted, pauseMs: 0 })
  assert.equal(unlisted.rows.get('cnd-3300')!.lastSyncedAt, now)
  assert.equal(unlisted.rows.get('cnd-recent')!.status, 'open')
  assert.equal(unlisted.rows.get('cnd-result')!.status, 'closed')
  assert.ok(!asked.includes(finishedUrl) && !asked.some(a => a.endsWith('/reciente')))

  // El sitio cambia la dirección de un llamado vigente: sigue abierto con la nueva.
  const renamed = memoryStore([
    { compraId: 'cnd-3294', status: 'amended', sourceUrl: `${CND_ORIGIN}/es/direccion-vieja`, tenderPeriod: future, lastSyncedAt: old },
  ])
  const moves = await syncCndCalls({ now, read: site, store: renamed, pauseMs: 0 })
  assert.equal(moves.closed, 0)
  assert.equal(renamed.rows.get('cnd-3294')!.status, 'amended')
  assert.ok(renamed.rows.get('cnd-3294')!.sourceUrl!.includes('17-2026'))

  // Tres páginas que no son una ficha no tapan la que sigue.
  const odd = memoryStore([
    ...[1, 2, 3].map(n => ({ compraId: `cnd-${n}`, status: 'open' as const, sourceUrl: `${CND_ORIGIN}/es/rara-${n}`, tenderPeriod: future, lastSyncedAt: old })),
    { compraId: 'cnd-3300', status: 'open', sourceUrl: `${CND_ORIGIN}/es/fuera-de-lista`, tenderPeriod: future, lastSyncedAt: old },
  ])
  await syncCndCalls({
    now, store: odd, pauseMs: 0,
    read: async address => address.includes('/rara-') ? { body: Buffer.from('<html></html>'), notFound: false } : moved(address),
  })
  assert.equal(odd.rows.get('cnd-3300')!.lastSyncedAt, now)

  console.log('cnd-calls.test.ts OK')
  process.exit(0)
}
main().catch((error) => { console.error(error); process.exit(1) })
