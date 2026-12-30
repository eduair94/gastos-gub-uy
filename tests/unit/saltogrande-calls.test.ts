/**
 * Los llamados de Salto Grande: el plazo sale del aviso, y una circular lo puede cambiar.
 *
 * La página y los textos son del 30-12-2026.
 * Run: npx tsx tests/unit/saltogrande-calls.test.ts
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { OpenCallProjection } from '../../src/jobs/open-calls/project'
import { deadlineAfter, mentionsCall, noticeDeadline, parseSgList, SG_LIST } from '../../src/jobs/open-calls/saltogrande/parse'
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
assert.throws(() => parseSgList('<html><body>Mantenimiento</body></html>'), /no trae licitaciones/)
assert.equal(parseSgList(html.replaceAll('https://www.saltogrande.org/docs', 'https://otro.example/docs'))[0]!.documents.length, 0, 'un enlace a otro sitio no entra')

// Los plazos
const text = (part: string) => Object.entries(texts).find(([name]) => name.includes(part))![1]
const iso = (date: Date | null) => date?.toISOString().slice(0, 16)
assert.equal(iso(noticeDeadline(text('llamado a Licitacion SG 790'))), '2027-01-11T10:00')
assert.equal(iso(noticeDeadline(text('SG 815'))), '2027-01-20T10:00')
assert.equal(iso(noticeDeadline(text('SG 721'))), '2027-03-18T10:00')
assert.equal(noticeDeadline('Fecha: miércoles 09 de diciembre de 2026. Hora: 09:00 horas.'), null, 'la visita de obra no es el plazo')
const first = new Date('2027-01-11T10:00:00Z')
assert.equal(iso(deadlineAfter(text('Circular N 1 SG 790'), first)), '2027-02-26T10:00', 'la fecha de la visita no es el plazo nuevo')
assert.equal(deadlineAfter(text('Circular N 2 SG 790'), first), first)
assert.equal(deadlineAfter('Se establece una nueva fecha para la visita obligatoria: 3 de febrero de 2027.', first), first)
assert.equal(deadlineAfter('Se resuelve prorrogar la presentación de ofertas sin fecha.', first), null)
assert.equal(iso(deadlineAfter('Se prorroga la presentación de ofertas hasta el día 5 de marzo de 2027.', first)), '2027-03-05T10:00')

for (const [words, expected] of [
  ['Se modifica la fecha de apertura de ofertas para el día 21 de enero de 2027.', '2027-01-21T10:00'],
  ['Se traslada la apertura de ofertas al día 21 de enero de 2027 a las 14:30 horas.', '2027-01-21T14:30'],
  ['Se extiende el plazo de presentación de ofertas hasta el 21/01/2027.', '2027-01-21T10:00'],
  ['Se proroga la recepción de ofertas hasta el jueves 21 de enero de 2027, a las 02:00 PM.', '2027-01-21T14:00'],
  ['Se prorroga la apertura del 11 de enero de 2027 al 21 de enero de 2027.', '2027-01-21T10:00'],
] as const) assert.equal(iso(deadlineAfter(words, first)), expected, words)
for (const words of [
  'Se fija nueva fecha de visita para el 15 de enero de 2027, sin cambio en la recepción de ofertas.',
  'La apertura de ofertas se realizará el día 21 de enero de 2027.',
  'Se posterga la apertura. La nueva fecha es el 21 de enero de 2027.',
  'Se extiende el plazo del 21 de enero de 2027 al 28 de enero de 2027.',
  'Se adelanta la apertura de ofertas al 5 de enero de 2027.',
]) assert.equal(deadlineAfter(words, first), null, `ante la duda no da fecha: ${words}`)
for (const words of [
  'Se modifica la cantidad del ítem 3. Se adjunta el plano.',
  'Se extiende el plazo de consultas hasta el 15 de enero de 2027.',
  'Las ofertas se reciben en la misma fecha.',
]) assert.equal(deadlineAfter(words, first), first, words)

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
  assert.equal(start.saved[0]!.call.status, 'amended')
  assert.equal(iso(start.saved[0]!.call.tenderPeriod!.endDate!), '2027-02-26T10:00')

  const later = memory([known('saltogrande-790'), known('saltogrande-815'), known('saltogrande-700'), known('saltogrande-600', { tenderPeriod: { endDate: new Date('2026-12-01T10:00:00Z') } })])
  asked.length = 0
  assert.deepEqual(await run(later), { inserted: 1, newlyOpenedCompraIds: ['saltogrande-821'] }, 'lo nuevo avisa')
  assert.deepEqual(later.closed, ['saltogrande-600', 'saltogrande-700'], 'cierra lo vencido y lo que salió de la página')
  assert.equal(asked.length, 2, 'lo que no cambió no se vuelve a leer')

  const circular = memory([known('saltogrande-790', { documents: listed[0]!.documents.slice(0, 2) }), known('saltogrande-815'), known('saltogrande-821')])
  await run(circular)
  assert.deepEqual(circular.saved.map(s => s.call.compraId), ['saltogrande-790'], 'una circular nueva se lee en la hora')

  const unclear = memory()
  const lines: string[] = []
  await run(unclear, { log: (m: string) => lines.push(m), textOf: async (b: Buffer) => (b.toString().includes('CIRCULAR') ? 'Se posterga la apertura de ofertas.' : b.toString()) })
  const doubtful = unclear.saved.find(s => s.call.compraId === 'saltogrande-790')!.call
  assert.equal(doubtful.tenderPeriod, undefined, 'un plazo dudoso no se publica')
  assert.match(doubtful.description!, /Leé la circular/)
  assert.ok(lines.some(l => l.includes('no se entiende a cuándo')))

  // Un corte al pedir la circular no toca lo guardado. Un archivo que no existe deja el plazo en duda.
  for (const [notFound, count] of [[false, 0], [true, 1]] as const) {
    const m = memory([known('saltogrande-790', { documents: [] }), known('saltogrande-815'), known('saltogrande-821')])
    await run(m, { read: async (url: string) => (decodeURIComponent(url).includes('Circular N 1') ? { body: null, notFound } : read(url)) })
    assert.equal(m.saved.length, count)
    if (count) assert.equal(m.saved[0]!.call.tenderPeriod, undefined)
  }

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
