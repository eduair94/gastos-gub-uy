/**
 * Los convenios marco: la ficha oficial da la vigencia, y cada persona recibe cada aviso una vez.
 *
 * Las páginas son del 30-12-2026, sin scripts ni menús.
 * Run: npx tsx tests/unit/framework-agreements.test.ts
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { agreementNotice, agreementSeen, daysOfValidity } from '../../shared/framework-agreements'
import type { IFrameworkAgreement } from '../../shared/models/framework_agreement'
import { renderAgreementEmail } from '../../src/emails/templates'
import { AgreementFollowModel } from '../../shared/models/agreement_follow'
import { FrameworkAgreementModel } from '../../shared/models/framework_agreement'
import { PushSubscriptionModel } from '../../shared/models/push_subscription'
import { UserModel } from '../../shared/models/user'
import { dueNotices, notifyAgreementFollowers } from '../../src/jobs/framework-agreements/notify'
import { parseAgreement, parseAgreementList } from '../../src/jobs/framework-agreements/parse'

const page = (name: string) => readFileSync(path.join(__dirname, '../fixtures/convenios-marco', `${name}.html`), 'utf8')
const now = new Date('2026-12-30T15:00:00Z')

// La lista y las fichas
const list = parseAgreementList(page('list'))
assert.equal(list.total, 51)
assert.equal(list.compraIds.length, 10)
assert.ok(list.compraIds.includes('1117336'))
assert.throws(() => parseAgreementList('<html><body>Mantenimiento</body></html>'), /no dice cuántos/)

const agreement = parseAgreement(page('extended'), '1117336', now)!
assert.deepEqual({ ...agreement, storeUrl: undefined, extensions: agreement.extensions.map(e => e.publishedAt.toISOString().slice(0, 10)) }, {
  compraId: '1117336', number: '2/2024', buyer: 'UACM - ARCE', object: 'ADQUISICIÓN DE INSUMOS PARA HEMODIÁLISIS',
  validUntil: new Date('2027-12-11T00:00:00Z'), resolvedAt: new Date('2025-12-04T00:00:00Z'),
  extensions: ['2026-11-27'], participants: 10, storeUrl: undefined, checkedAt: now,
})
assert.match(agreement.storeUrl!, /^https:\/\/www\.comprasestatales\.gub\.uy\/tienda\/results\.php/)
assert.equal(parseAgreement(page('void'), '1350656', now), null, 'sin adjudicación no hay vigencia')
assert.throws(() => parseAgreement(page('extended').replace(/Fecha Vigencia/g, 'Otra'), '1', now), /no trae la vigencia/)
assert.throws(() => parseAgreement('<html></html>', '1', now), /no tiene la forma/)

// El día de Uruguay, no el de UTC: a las 22:00 del 30 en Montevideo ya es 31 en UTC
const day = (iso: string) => new Date(`${iso}T00:00:00Z`)
assert.equal(daysOfValidity(day('2026-12-30'), new Date('2026-12-31T01:00:00Z')), 0)
assert.equal(daysOfValidity(day('2026-12-30'), new Date('2026-12-31T04:00:00Z')), -1)

// Cada aviso sale una vez
const until = day('2027-06-30')
const at = (iso: string) => new Date(`${iso}T11:00:00Z`)
let seen = agreementSeen(until, at('2026-12-30'))
const sent: string[] = []
for (let d = at('2026-12-30'); d < at('2027-07-10'); d = new Date(d.getTime() + 86_400_000)) {
  const notice = agreementNotice(seen, until, d)
  if (!notice) continue
  sent.push(`${notice.kind} ${notice.daysLeft}`)
  seen = agreementSeen(until, d)
}
assert.deepEqual(sent, ['expiring 90', 'expiring 30'])
assert.equal(agreementNotice(agreementSeen(until, at('2027-06-20')), until, at('2027-06-21')), null, 'quien lo sigue sobre la fecha ya la vio')
assert.equal(agreementNotice({ validUntil: until }, until, at('2027-06-10'))?.daysLeft, 20, 'un job caído el día 30 avisa al volver')
assert.equal(agreementNotice({ validUntil: until }, until, at('2027-07-02')), null, 'vencido no «vence»')
assert.deepEqual(agreementNotice({ validUntil: until, stage: 30 }, day('2028-06-30'), at('2027-06-21')), { kind: 'moved', from: until, to: day('2028-06-30'), daysLeft: 375 })
assert.deepEqual(agreementSeen(day('2028-06-30'), at('2027-06-21')), { validUntil: day('2028-06-30') }, 'la prórroga vuelve a habilitar los dos avisos')

// Un correo por persona
const other: IFrameworkAgreement = { ...agreement, compraId: '2', object: 'Ropa <script>alert(1)</script>', validUntil: day('2027-01-20') }
const old = { validUntil: day('2026-12-11') }
const due = dueNotices([
  { id: 'a', userId: 'ana', compraId: '1117336', seen: old },
  { id: 'b', userId: 'ana', compraId: '2', seen: { validUntil: other.validUntil } },
  { id: 'c', userId: 'beto', compraId: '1117336', seen: agreementSeen(agreement.validUntil, now) },
  { id: 'd', userId: 'beto', compraId: 'borrado', seen: old },
], [agreement, other], now)
assert.deepEqual([...due].map(([user, items]) => [user, items.map(i => i.notice.kind)]), [['ana', ['moved', 'expiring']]])

for (const locale of ['es', 'en'] as const) {
  const email = renderAgreementEmail({ items: due.get('ana')!, appBaseUrl: 'https://x.uy', unsubscribeUrl: 'https://x.uy/baja', locale })
  assert.ok(!email.html.includes('<script>'), 'el objeto sale escapado')
  assert.ok(email.html.includes('https://x.uy/baja') && email.text.includes('https://x.uy/baja'))
  assert.ok(email.text.includes(`https://x.uy${locale === 'en' ? '/en' : ''}/convenios-marco`))
  assert.match(email.text, locale === 'es' ? /Nueva fecha de vigencia: 11 de diciembre de 2027\. Antes era 11 de diciembre de 2026\.[\s\S]*Vence el 20 de enero de 2027, en 21 días\./ : /It was 11 December 2026\.[\s\S]*in 21 days\./)
}

// `seen` avanza sólo si el correo salió
const stub = (target: object, name: string, value: unknown) => Object.defineProperty(target, name, { value, configurable: true })
const rows = (docs: unknown[]) => () => ({ lean: async () => docs })
const writes: unknown[] = []
stub(AgreementFollowModel, 'find', rows([{ _id: 'a', userId: 'ana', compraId: '1117336', seen: old }]))
stub(AgreementFollowModel, 'bulkWrite', async (ops: unknown[]) => { writes.push(...ops) })
stub(FrameworkAgreementModel, 'find', rows([agreement]))
stub(UserModel, 'find', rows([{ uid: 'ana', email: 'a@b.uy', emailVerified: true, status: 'active', notificationPrefs: { enabled: true }, unsubscribeToken: 't' }]))
stub(PushSubscriptionModel, 'distinct', async () => [])

async function main() {
  const quiet = () => {}
  await notifyAgreementFollowers({ send: async () => ({ ok: false, skipped: true }) }, now, quiet)
  await notifyAgreementFollowers({ send: async () => ({ ok: false, error: 'x' }) }, now, quiet)
  assert.equal(writes.length, 0, 'un correo que no salió se vuelve a mandar mañana')
  await notifyAgreementFollowers({ send: async () => ({ ok: true }) }, now, quiet)
  assert.equal(writes.length, 1)
  console.log('framework-agreements: OK')
}
void main()
