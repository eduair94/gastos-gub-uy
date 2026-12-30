/**
 * Quien guarda un llamado se entera de lo que cambia, una sola vez.
 *
 * Run: npx tsx tests/unit/saved-call-changes.test.ts
 */
import assert from 'node:assert/strict'
import { callChange, changeLines, snapshotMark, snapshotOf } from '../../shared/alerts/call-change'
import { buildAlertCard, renderPushPayload, renderTelegramHtml } from '../../shared/alerts/build-alert-content'
import { renderChangeEmail } from '../../src/emails/templates'
import { notifySavedCallChanges, type ChangeNotice, type SavedCallRow, type SavedCallStore } from '../../src/jobs/alerts/watch-saved-calls'
import type { IOpenCall } from '../../shared/types/monitor'

type Call = Parameters<typeof snapshotOf>[0] & { compraId: string }
const now = new Date('2026-12-30T15:00:00Z')
const doc = (name: string) => ({ url: `https://x.uy/${name}.pdf`, title: name })
const base: Call = { compraId: '1', status: 'open', tenderPeriod: { endDate: new Date('2027-01-05T10:00:00Z') }, documents: [doc('Pliego')] }
const seen = snapshotOf(base)
const change = (patch: Partial<Call>) => callChange(seen, { ...base, ...patch }, now)

// Qué es un cambio
assert.equal(change({}), null)
assert.equal(change({ documents: [{ ...doc('Pliego'), url: 'http://x.uy/Pliego.pdf' }] }), null, 'el mismo archivo por http')
assert.equal(change({ status: 'clarification' }), null, 'el estado solo no dice qué cambió')
assert.equal(change({ status: 'closed', tenderPeriod: { endDate: new Date('2026-12-30T11:00:00Z') } }), null, 'llegó a su plazo')
assert.equal(change({ status: 'closed' })!.ended, 'closed', 'cerró antes')
assert.equal(change({ status: 'cancelled', documents: [doc('Pliego'), doc('Resolución')] })!.documents, undefined)
assert.equal(callChange({ ...seen, status: 'awarded' }, { ...base, status: 'cancelled' }, now), null)
assert.equal(callChange({ ...seen, status: 'closed' }, { ...base, status: 'awarded' }, now)!.ended, 'awarded')

// Las frases
const extended = change({ status: 'amended', tenderPeriod: { endDate: new Date('2027-01-12T10:30:00Z') }, documents: [doc('Pliego'), doc('Aclaración 1')] })!
const lines = changeLines(extended)
assert.match(lines[0]!, /^Nuevo plazo: 12 de enero.*10:30\. Antes era 5 de enero.*10:00\.$/)
assert.equal(lines[1], '1 documento nuevo: Aclaración 1.')
assert.deepEqual(changeLines(JSON.parse(JSON.stringify(extended))), lines, 'las fechas viajan como texto')
assert.match(changeLines(extended, 'en')[0]!, /^New deadline: 12 January.*10:30\. It was 5 January/)
assert.equal(changeLines({ documents: { titles: ['A', 'B', 'C'], count: 5 } })[0], '5 documentos nuevos: A, B, C y 2 más.')
assert.equal(changeLines({ documents: { titles: [], count: 1 } })[0], '1 documento nuevo.')
assert.equal(changeLines({ ended: 'awarded' })[0], 'Se publicó la resolución del llamado.')

// Cada canal lo dice
const call = { ...base, title: 'Tóner <b>', buyer: { name: 'MSP' }, items: [], classificationSet: [] } as unknown as IOpenCall
const card = buildAlertCard(call, { appBaseUrl: 'https://s.uy', change: extended, now })
assert.equal(renderPushPayload(card).body, lines.join(' '))
assert.ok(renderTelegramHtml(card).includes('🔔 1 documento nuevo: Aclaración 1.'))
const mail = renderChangeEmail({ calls: [{ compraId: '1', title: card.objeto, url: card.url, changes: ['<i>x</i>'] }], appBaseUrl: 'https://s.uy', unsubscribeUrl: 'https://s.uy/u' })
assert.equal(mail.subject, 'Cambió un llamado que guardaste: Tóner <b>')
assert.ok(mail.html.includes('&lt;i&gt;x&lt;/i&gt;') && !mail.html.includes('<i>x</i>'), 'un título de documento no escribe HTML')
assert.ok(!renderPushPayload(buildAlertCard(call, { appBaseUrl: 'https://s.uy', now })).body.includes('plazo'))

function memoryStore(rows: SavedCallRow[], calls: Map<string, Call>) {
  const sent = new Map<string, ChangeNotice>()
  const rearmed: string[] = []
  const store: SavedCallStore = {
    saved: async () => rows.map(r => ({ ...r })),
    calls: async ids => ids.flatMap(id => calls.get(id) ?? []),
    channels: async ids => new Map(ids.filter(id => id !== 'sin-avisos').map(id => [id, ['inapp', 'email']])),
    enqueue: async (notices) => {
      const before = sent.size
      for (const n of notices) if (!sent.has(n.dedupeKey)) sent.set(n.dedupeKey, n)
      return sent.size - before
    },
    remember: async (updates) => {
      for (const u of updates) {
        rows.find(r => r.id === u.id)!.seen = u.seen
        if (u.rearm) rearmed.push(u.id)
      }
    },
  }
  return { store, sent, rearmed }
}

async function main() {
  const rows: SavedCallRow[] = [
    { id: 'a', userId: 'ana', compraId: '1', seen },
    { id: 'b', userId: 'beto', compraId: '1' },
    { id: 'c', userId: 'sin-avisos', compraId: '1', seen },
    { id: 'd', userId: 'ana', compraId: 'borrado', seen },
  ]
  const calls = new Map([['1', base]])
  const { store, sent, rearmed } = memoryStore(rows, calls)
  const run = () => notifySavedCallChanges({ now, store })

  assert.deepEqual(await run(), { watched: 4, changed: 0, enqueued: 0 }, 'lo que ya estaba guardado sólo se anota')
  assert.deepEqual(rows[1]!.seen, seen)

  calls.set('1', { ...base, status: 'amended', tenderPeriod: { endDate: new Date('2027-01-12T10:30:00Z') } })
  // El aviso se guardó y `seen` no: la corrida siguiente no lo repite.
  const { remember } = store
  store.remember = async () => { throw new Error('mongo') }
  await assert.rejects(run(), /mongo/)
  assert.equal(sent.size, 4, 'dos personas por dos canales')
  store.remember = remember
  assert.deepEqual(await run(), { watched: 4, changed: 3, enqueued: 0 })
  assert.deepEqual(rearmed, ['a', 'b', 'c'], 'el recordatorio vuelve a salir con el plazo nuevo')
  assert.deepEqual(await run(), { watched: 4, changed: 0, enqueued: 0 })

  // Un documento que falta en una lectura y vuelve no es nuevo.
  const current = calls.get('1')!
  calls.set('1', { ...current, documents: [] })
  assert.equal((await run()).changed, 0)
  calls.set('1', current)
  assert.equal((await run()).changed, 0)

  // Otra prórroga es otro aviso.
  calls.set('1', { ...current, tenderPeriod: { endDate: new Date('2027-01-20T10:30:00Z') } })
  assert.equal((await run()).enqueued, 4)
  // El plazo vuelve a una fecha que ya tuvo: también es otro aviso.
  calls.set('1', current)
  assert.equal((await run()).enqueued, 4)
  assert.notEqual(snapshotMark(rows[0]!.seen!), snapshotMark(seen))

  console.log('saved-call-changes.test.ts OK')
  process.exit(0)
}
main().catch((error) => { console.error(error); process.exit(1) })
