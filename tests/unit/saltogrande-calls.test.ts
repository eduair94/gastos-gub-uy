/**
 * Los llamados de Salto Grande: el plazo sale del aviso. Con circulares, la ficha no lo afirma.
 *
 * La página y los textos son del 30-12-2026.
 * Run: npx tsx tests/unit/saltogrande-calls.test.ts
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { OpenCallProjection } from '../../src/jobs/open-calls/project'
import { mentionsCall, noticeDeadline, parseSgList, SG_LIST, sgCall } from '../../src/jobs/open-calls/saltogrande/parse'
import { syncSaltoGrandeCalls } from '../../src/jobs/open-calls/saltogrande/sync'
import type { SourceStore, StoredCall } from '../../src/jobs/open-calls/source-store'

const file = (name: string) => readFileSync(path.join(__dirname, '../fixtures/saltogrande', name), 'utf8')
const html = file('list.html')
const texts = JSON.parse(file('texts.json')) as Record<string, string>
const now = new Date('2026-12-30T15:00:00Z')

// La página: sin la copia en portugués, sin el reservado a empresas argentinas y sin el que no lleva número
const listed = parseSgList(html)
assert.deepEqual(listed.map(l => l.compraId), ['saltogrande-790', 'saltogrande-815', 'saltogrande-821'])
assert.equal(listed[0]!.reference, 'Licitación Pública SG 790')
assert.match(listed[0]!.object, /^CONSTRUCCIÓN DE UN NUEVO EDIFICIO .* SALTO GRANDE$/)
assert.deepEqual(listed[0]!.documents.map(d => d.documentType), ['tenderNotice', 'biddingDocuments', 'clarifications', 'clarifications'])
for (const [from, to] of [['>Circulares<', '>Novedades<'], ['>Pliegos<', '>Prórrogas<']] as const) {
  assert.ok(html.includes(from))
  assert.ok(parseSgList(html.replaceAll(from, to))[0]!.documents.some(d => d.documentType === 'clarifications'), `${to}: lo que no se conoce cuenta como circular`)
}
assert.deepEqual([...new Set(listed[2]!.documents.map(d => d.documentType))], ['tenderNotice', 'biddingDocuments'], 'las especificaciones no son una circular')
const twice = { ...listed[1]!, documents: [listed[1]!.documents[0]!, ...listed[1]!.documents] }
assert.equal(sgCall(twice, new Date('2027-01-20T10:00:00Z'), now).tenderPeriod, undefined, 'con dos avisos no se afirma un plazo')
assert.throws(() => parseSgList('<html><body>Mantenimiento</body></html>'), /no trae licitaciones/)
assert.equal(parseSgList(html.replaceAll('https://www.saltogrande.org/docs', 'https://otro.example/docs'))[0]!.documents.length, 0, 'un enlace a otro sitio no entra')

// Los plazos
const text = (part: string) => Object.entries(texts).find(([name]) => name.includes(part))![1]
const iso = (date: Date | null) => date?.toISOString().slice(0, 16)
assert.equal(iso(noticeDeadline(text('llamado a Licitacion SG 790'))), '2027-01-11T10:00')
assert.equal(iso(noticeDeadline(text('SG 815'))), '2027-01-20T10:00')
assert.equal(iso(noticeDeadline(text('SG 721'))), '2027-03-18T10:00')
assert.equal(noticeDeadline('Fecha: miércoles 09 de diciembre de 2026. Hora: 09:00 horas.'), null, 'la visita de obra no es el plazo')
// El sitio cambia cómo escribe los números
assert.throws(() => parseSgList(html.replace(/SG[\s-]*(\d+)/g, 'SG N° $1')), /no trae licitaciones/)
assert.ok(mentionsCall(html.replace(/SG 790/g, 'SG N° 790'), 'saltogrande-790'))
assert.ok(!mentionsCall(html, 'saltogrande-700'))

// La sincronización
function memory(stored: StoredCall[] = []) {
  const saved: { call: OpenCallProjection, backlog?: boolean | undefined }[] = []
  const closed: string[] = []
  const store: SourceStore = {
    stored: async () => stored,
    save: async (call, _now, backlog) => {
      saved.push({ call, backlog })
      return !stored.some(s => s.compraId === call.compraId)
    },
    close: async (ids) => { closed.push(...ids) },
  }
  return { store, saved, closed }
}
const asked: string[] = []
const read = async (url: string) => {
  asked.push(url)
  return { body: Buffer.from(url === SG_LIST ? html : texts[decodeURIComponent(url.split('/').pop()!)] ?? ''), notFound: false }
}
const textOf = async (buffer: Buffer) => buffer.toString('utf8')
const run = (m: ReturnType<typeof memory>, extra = {}) => syncSaltoGrandeCalls({ now, read, textOf, store: m.store, ...extra })
const known = (id: string, extra: Partial<StoredCall> = {}): StoredCall => ({
  compraId: id, status: 'open', lastSyncedAt: new Date(now.getTime() - 3_600_000), tenderPeriod: { endDate: new Date('2027-02-26T10:00:00Z') },
  documents: listed.find(l => l.compraId === id)?.documents ?? [], ...extra,
})

async function main() {
  const start = memory()
  assert.deepEqual(await run(start), { inserted: 3, newlyOpenedCompraIds: [] }, 'la primera corrida no avisa')
  assert.ok(start.saved.every(s => s.backlog === true))
  const [with790, with815] = start.saved.map(s => s.call)
  assert.equal(with790!.status, 'clarification')
  assert.equal(with790!.tenderPeriod, undefined, 'con circulares no se afirma un plazo')
  assert.match(with790!.description!, /el 11\/01\/2027 a las 10:00\. Después salieron circulares u otros avisos/)
  assert.equal(with815!.status, 'open')
  assert.equal(iso(with815!.tenderPeriod!.endDate!), '2027-01-20T10:00')

  const later = memory([known('saltogrande-790'), known('saltogrande-815'), known('saltogrande-700'), known('saltogrande-600', { tenderPeriod: { endDate: new Date('2026-12-01T10:00:00Z') } })])
  asked.length = 0
  assert.deepEqual(await run(later), { inserted: 1, newlyOpenedCompraIds: ['saltogrande-821'] }, 'lo nuevo avisa')
  assert.deepEqual(later.closed, ['saltogrande-600', 'saltogrande-700'], 'cierra lo vencido y lo que salió de la página')
  assert.equal(asked.length, 2, 'lo que no cambió no se vuelve a leer')

  const circular = memory([known('saltogrande-790', { documents: listed[0]!.documents.slice(0, 2) }), known('saltogrande-815'), known('saltogrande-821')])
  await run(circular)
  assert.deepEqual(circular.saved.map(s => s.call.compraId), ['saltogrande-790'], 'una circular nueva se ve en la hora')
  assert.equal(circular.saved[0]!.call.tenderPeriod, undefined, 'y retira el plazo que ya estaba guardado')

  const wrong = memory([known('saltogrande-790', { status: 'closed' }), known('saltogrande-815'), known('saltogrande-821')])
  await run(wrong)
  assert.deepEqual(wrong.saved.map(s => s.call.compraId), ['saltogrande-790'], 'lo que se cerró por error vuelve en la hora')

  const relabelled = memory([known('saltogrande-790'), known('saltogrande-815'), known('saltogrande-821')])
  const changed = html.replace(/SG[\s-]*790/g, 'SG N° 790')
  await run(relabelled, { read: async (url: string) => (url === SG_LIST ? { body: Buffer.from(changed), notFound: false } : read(url)) })
  assert.deepEqual(relabelled.closed, [], 'un llamado que la página nombra no se cierra')

  await assert.rejects(run(memory(), { read: async () => ({ body: null, notFound: false }) }), /no se pudo leer/)
  console.log('saltogrande-calls: OK')
}
void main()
