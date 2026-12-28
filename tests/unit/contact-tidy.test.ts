/** Corré con: npx tsx tests/unit/contact-tidy.test.ts. Los textos son datos reales que estaban publicados. */
import assert from 'node:assert/strict'
import { barePhone, isDate, tidyContact } from '../../src/jobs/enrich/tidy'
import { mergeCandidates, normalizeEmail } from '../../src/jobs/enrich/hygiene'
import { ContactSharing, resplitContact } from '../../src/jobs/enrich/ownership'
import type { ContactFields } from '../../src/jobs/enrich/ownership'
import { createDeiResolver } from '../../src/jobs/enrich/resolvers/dei'
import { extractEmailsFromHtml } from '../../src/jobs/enrich/resolvers/website'
import { extractWebsiteContactDetails } from '../../src/jobs/enrich/website-contact-details'

for (const d of ['2021-08-09', '2026.12.28', '2031/02/28', '20261228', '2019-2026', '2019 – 2026']) assert.ok(isDate(d), d)
// «2030 xxxx» es una numeración real de Montevideo.
for (const p of ['2030 9320', '+598 2030 4000', '2030-1212', '2176-9163', '20372063', '20301212', '2030-2000', '2021-13-09', '2021-08.09', '099 123 456']) assert.ok(!isDate(p), p)

for (const [raw, clean] of [
  ['Tel.: (+598) 2 915 55 00', '(+598) 2 915 55 00'], ['TELÉFONO092 645 353Llamanos', '092 645 353'],
  ['(+598) 2308 8832 / ceiur@cei.com.uy', '(+598) 2308 8832'], ['Llamar2201 1432*', '2201 1432'],
  ['(2915 5500', '2915 5500'], ['+598 2030 9320', '+598 2030 9320'],
] as const) assert.equal(barePhone(raw), clean)

const page = (body: string) => extractWebsiteContactDetails(`<footer>${body}</footer>`, 'https://x.uy/')
assert.deepEqual(page('Actualizado 2026-12-28. Tel. 2915 5500').phones, ['2915 5500'])
assert.deepEqual(page('© 2019 - 2026 Empresa SA').phones, [])
assert.deepEqual(page('<a href="tel:092645353">TELÉFONO092 645 353Llamanos</a>').phones, ['092 645 353'])

const found = (html: string) => extractEmailsFromHtml(html, 'x.uy').map(e => e.email)
assert.deepEqual(found('{"html":"\\u003ca\\u003econtacto@x.uy\\u003c/a\\u003e"}'), ['contacto@x.uy'])
assert.deepEqual(found('ana\\u002dp@x.uy'), ['ana-p@x.uy'])
assert.deepEqual(found('<a href="mailto:ventas@x.uy">'), ['ventas@x.uy'])
for (const raw of ['%20contacto@x.uy', 'u003econtacto@x.uy', 'mailto:%20contacto@x.uy']) assert.equal(normalizeEmail(raw), 'contacto@x.uy')

const mail = (email: string) => ({ email, source: 'website', sourceUrl: 'https://x.uy/', confidence: 0.75, isRoleAccount: false, mxValid: true, status: 'valid' }) as ContactFields['emails'][number]
const tel = (phone: string, source = 'website') => ({ phone, source, sourceUrl: 'https://x.uy/', confidence: 0.8 }) as ContactFields['phones'][number]
const doc = (over: Partial<ContactFields>): ContactFields => ({
  rut: '219532140013', name: 'COOPERATIVA SOCIAL TESSA', website: null, websiteSource: null, emails: [], phones: [], phone: null, phoneSource: null,
  websitePhone: null, websiteAddress: null, contactFormUrl: null, socialLinks: [], mapsUrl: null, hours: null, ...over,
})

// La copia del registro oficial gana: sin ella, la regla de correos compartidos lo apartaría.
assert.deepEqual(tidyContact(doc({ emails: [mail('u003eana@x.uy'), { ...mail('ana@x.uy'), source: 'dei', confidence: 0.5 }] })).emails!.map(e => e.source), ['dei'])

// Una ficha sin teléfono principal sigue sin él.
assert.equal(tidyContact(doc({ phones: [tel('2915 5500')] })).phone, null)

{
  const row = doc({
    emails: [mail('u003econtacto@x.uy'), mail('contacto@x.uy'), mail('ana@x.uy')],
    phones: [tel('2026-12-28'), tel('Tel: 2915 5500'), tel('2915 5500 (Juan)', 'dei')],
    phone: '2026-12-28', phoneSource: 'website', websitePhone: '2026-12-28',
  })
  const clean = { ...row, ...tidyContact(row) }
  assert.deepEqual(clean.emails.map(e => e.email), ['contacto@x.uy', 'ana@x.uy'])
  assert.deepEqual(clean.phones.map(p => p.phone), ['2915 5500', '2915 5500 (Juan)'], 'el teléfono de un registro oficial no se toca')
  assert.deepEqual([clean.phone, clean.phoneSource, clean.websitePhone], ['2915 5500', 'website', null])
  assert.deepEqual({ ...clean, ...tidyContact(clean) }, clean, 'repetirla no cambia nada')
}
// Un sitio descartado se aparta con todo lo que se leyó en él. Lo que vino de otro lado queda.
{
  const bad = doc({
    website: 'https://www.tessa.com.uy/', websiteSource: 'webSearch', websitePhone: '2623 7210',
    emails: [{ ...mail('info@tessa.com.uy'), sourceUrl: 'https://www.tessa.com.uy/' }, { ...mail('tessacoop@gmail.com'), source: 'dei', sourceUrl: null },
      { ...mail('ventas@tessa.com.uy'), source: 'webSearch', sourceUrl: 'https://guia.uy/tessa' }],
    phones: [{ ...tel('2623 7210'), sourceUrl: 'https://www.tessa.com.uy/' }], phone: '2623 7210', phoneSource: 'website',
  })
  const sharing = new ContactSharing([bad])
  const once = resplitContact(bad, [], sharing)
  assert.deepEqual([once.own.website, once.own.websitePhone, once.own.phone, once.own.phones], [null, null, null, []])
  assert.equal(once.own.primaryEmail, 'tessacoop@gmail.com')
  assert.equal(once.foreign[0]!.website, bad.website)
  const twice = resplitContact({ ...bad, ...once.own }, once.foreign, sharing)
  assert.deepEqual(twice, once, 'repetirla no cambia nada')
  assert.equal(resplitContact({ ...bad, websiteSource: 'dei' }, [], sharing).own.website, bad.website, 'lo que declaró al registro vale')
  assert.equal(resplitContact({ ...bad, websiteSource: 'dei' }, [], sharing).foreign.flatMap(f => f.emails).length, 0, 'con el sitio declarado, sus correos también')
  for (const none of ['https://NULL', 'https://No tiene.', 'https://no tiene']) assert.equal(resplitContact({ ...bad, website: none, websiteSource: 'dei' }, [], sharing).own.website, null, none)
  const other = { ...bad, rut: '216226410012' }
  assert.equal(resplitContact(other, [], new ContactSharing([other])).own.website, bad.website, 'la dueña lo conserva')
}

async function main() {
  const site = async (sitioWeb: string) => (await createDeiResolver({ collection: () => ({ findOne: async () => ({ sitioWeb }) }) } as never)
    .resolve({ supplierId: '1', rut: '211338610012', name: 'MICROCOSMOS' })).website
  for (const bad of ['NULL', 'no', 'https://NULL', 'No tiene.']) assert.equal(await site(bad), null, bad)
  assert.equal(await site('www.empresa.com.uy'), 'https://www.empresa.com.uy')
  assert.equal(await site('http://empresa.uy/contacto'), 'http://empresa.uy/contacto')
  const merged = await mergeCandidates([{ email: '%20info@x.uy', source: 'website', confidence: 0.7 }, { email: 'info@x.uy', source: 'website', confidence: 0.6 }], async () => true)
  assert.deepEqual(merged.map(e => e.email), ['info@x.uy'])
  const official = await mergeCandidates([{ email: 'info@x.uy', source: 'website', confidence: 0.75 }, { email: 'info@x.uy', source: 'impo', confidence: 0.3 }], async () => true)
  assert.deepEqual(official.map(e => e.source), ['impo'])
  console.log('contact-tidy: ok')
}
main().catch((e) => { console.error(e); process.exit(1) })
