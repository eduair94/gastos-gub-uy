/** Corré con: npx tsx tests/unit/contact-ownership.test.ts */
import assert from 'node:assert/strict'
import { ContactSharing, nameMatchesSite, resplitContact, siteOf, splitContact } from '../../src/jobs/enrich/ownership'
import type { ContactFields } from '../../src/jobs/enrich/ownership'
import { isJunkEmail } from '../../src/jobs/enrich/hygiene'

// Correos que nadie lee: claves de Sentry y textos de plantilla. Todos estaban publicados.
for (const e of ['605a7baede844d278b89dc95ae0a9123@sentry-next.wixpress.com', '0fd2930120484402ac9adfb9e05cacd5@o37417.ingest.sentry.io',
  'correo@dominio.com', 'ejemplo@misitio.com', 'sin@datos.nop', 'usuario@dominio.com', 'tu.email@ejemplo.com', 'info@yourcompany.example.com',
  'ejemplo@gmail.com', 'tucorreo@gmail.com', 'su-email@ejemplo.com']) assert.ok(isJunkEmail(e), e)
for (const e of ['correo@lapiara.com.uy', 'info@agesic.gub.uy', 'nombreapellido@gmail.com', 'filatelia@correo.com.uy', 'tulio@gmail.com',
  'ventas@ejemplar.com.uy']) assert.ok(!isJunkEmail(e), e)

for (const [name, host] of [['TRAFIGURA PTE LTD', 'trafigura.com'], ['D.M.O. SRL', 'clinicadmo.uy'], ['SGS ARGENTINA SA', 'sgs.com'],
  ['LABORATORIO TECNOLOGICO DEL URUGUAY', 'latu.org.uy'], ['INTENDENCIA DE MONTEVIDEO', 'montevideo.gub.uy'],
  ['ADMINISTRACION NACIONAL DE CORREOS', 'correo.com.uy'], ['CERRO FORTIN SRL', 'cerrofortin.uy'],
  ['SECRETARIA NACIONAL DEL DEPORTE', 'gub.uy/secretaria-nacional-deporte'], ['ARNALDO C CASTRO S A', 'arnaldocastro.com.uy']] as const) {
  assert.ok(nameMatchesSite(name, host), `${name} es dueña de ${host}`)
}
for (const [name, host] of [['TARMA SOCIEDAD ANONIMA', 'pccompu.com.uy'], ['EMPRESA DE SERVICIOS SRL', 'servicios.com.uy'],
  ['COOPERATIVA SOCIAL DE MALDONADO', 'cooperativas.com.uy'], ['X', 'abc.uy'], ['', 'abc.uy'],
  ['DIRECCION NACIONAL DE ORDENAMIENTO', 'gub.uy/direccion-nacional-aduanas'], ['LUNCHEON TICKETS S A', 'workspace.sinergia.uy']] as const) assert.ok(!nameMatchesSite(name, host), `${name} no es dueña de ${host}`)

assert.equal(siteOf('https://www.gub.uy/secretaria-nacional-deporte/?x=1'), 'gub.uy/secretaria-nacional-deporte')
assert.equal(siteOf('http://www.Ferrere.com:80/es'), 'ferrere.com')
assert.equal(siteOf(null), null)

const mail = (email: string, source = 'website', sourceUrl: string | null = null) =>
  ({ email, source, sourceUrl, confidence: 0.5, isRoleAccount: false, mxValid: true, status: 'valid' }) as ContactFields['emails'][number]
const doc = (rut: string, name: string, over: Partial<ContactFields> = {}): ContactFields => ({
  rut, name, website: null, websiteSource: null, emails: [], phones: [], phone: null, phoneSource: null, websitePhone: null,
  websiteAddress: null, contactFormUrl: null, socialLinks: [], mapsUrl: null, hours: null, ...over,
})
const site = { website: 'https://www.ferrere.com/es', websiteSource: 'googleMaps' as const, mapsUrl: 'https://maps/x', hours: 'L a V' }
const tel = { phone: '2900 1000', source: 'googleMaps' as const, sourceUrl: null, confidence: 0.6 }

const owner = doc('1', 'ESTUDIO FERRERE SC', { ...site, emails: [mail('ferrere@ferrere.com')], phones: [tel] })
const tenant = doc('2', 'ELGOOD S.A.', {
  ...site, phone: tel.phone, phoneSource: 'googleMaps', websitePhone: '2900 1001',
  emails: [mail('rrhh@ferrere.com', 'website', 'https://ferrere.com/es/contacto'), mail('elgood@adinet.com.uy', 'dei')],
  phones: [tel, { phone: '099 111 222', source: 'dei', sourceUrl: null, confidence: 1 }],
})
const sharing = new ContactSharing([owner, tenant])

assert.equal(splitContact(owner, sharing).foreign, null, 'la dueña del dominio conserva todo')
const { own, foreign } = splitContact(tenant, sharing)
assert.equal(own.website, null)
assert.equal(own.websitePhone, null)
assert.equal(own.mapsUrl, null)
assert.deepEqual(own.emails.map(e => e.email), ['elgood@adinet.com.uy'], 'el correo declarado al registro queda')
assert.equal(own.primaryEmail, 'elgood@adinet.com.uy')
assert.equal(own.phone, '099 111 222', 'el teléfono principal pasa al que declaró')
assert.equal(own.phoneSource, 'dei')
assert.equal(foreign?.website, site.website)

// Repetir la limpieza da lo mismo: lo apartado sigue contando para saber cuántas lo comparten.
const cleaned = { ...tenant, ...own, foreignContact: foreign }
assert.deepEqual(resplitContact(cleaned, foreign, new ContactSharing([owner, cleaned])), { own, foreign })

// La búsqueda encuentra después el sitio propio: lo del estudio sigue apartado y no se pierde.
const found = { ...cleaned, website: 'https://elgood.com.uy', websiteSource: 'webSearch' as const, websitePhone: '2400 5000' }
const second = resplitContact(found, foreign, new ContactSharing([owner, found]))
assert.equal(second.own.website, 'https://elgood.com.uy')
assert.equal(second.own.websitePhone, '2400 5000')
for (const f of ['websiteAddress', 'mapsUrl', 'hours'] as const) assert.equal(second.own[f], null, f)
assert.deepEqual(second.own.phones.map(p => p.phone), ['099 111 222'])
assert.deepEqual(second.own.emails.map(e => e.email), ['elgood@adinet.com.uy'])
assert.deepEqual(second.foreign, foreign)
const third = { ...found, ...second.own, foreignContact: second.foreign }
assert.deepEqual(resplitContact(third, second.foreign, new ContactSharing([owner, third])), second)

// El segundo sitio también es ajeno: los datos del primero no vuelven con él.
const other = doc('3', 'PCCOMPU SRL', { website: 'https://pccompu.com.uy', websiteSource: 'googleMaps' })
const gmail = mail('recepcion.estudio@gmail.com', 'website', 'https://ferrere.com/es/contacto')
const twiceWrong = { ...tenant, ...own, website: 'https://pccompu.com.uy', websiteSource: 'webSearch' as const, foreignContact: { ...foreign!, emails: [...foreign!.emails, gmail] } }
let state = resplitContact(twiceWrong, twiceWrong.foreignContact, new ContactSharing([owner, other, twiceWrong]))
for (let run = 0; run < 3; run++) {
  assert.equal(state.own.website, null)
  assert.deepEqual(state.own.emails.map(e => e.email), ['elgood@adinet.com.uy'], `corrida ${run}`)
  assert.equal(state.foreign?.website, 'https://pccompu.com.uy')
  const row = { ...twiceWrong, ...state.own, foreignContact: state.foreign }
  const next = resplitContact(row, row.foreignContact, new ContactSharing([owner, other, row]))
  if (run) assert.deepEqual(next, state)
  state = next
}

// Google Maps vuelve a publicar el mismo sitio ajeno: se aparta otra vez.
const relapse = { ...cleaned, ...site }
assert.equal(resplitContact(relapse, foreign, new ContactSharing([owner, relapse])).own.website, null)

// Si las otras dejan de mostrarlo, el dato vuelve a su ficha.
const alone = resplitContact(cleaned, foreign, new ContactSharing([cleaned]))
assert.equal(alone.own.website, site.website)
assert.equal(alone.foreign, null)

// Un teléfono de Google Maps ajeno arrastra al sitio de esa ficha, salvo que el sitio lleve el nombre.
const desk = (rut: string, name: string, website: string) => doc(rut, name, { website, websiteSource: 'googleMaps', phones: [tel], mapsUrl: 'https://maps/y' })
const coworkers = [desk('1', 'ALFA SA', 'cowork.uy'), desk('2', 'BETA SA', 'beta.com.uy'), desk('3', 'GAMMA SA', 'oficinas.uy')]
assert.equal(splitContact(coworkers[0]!, new ContactSharing(coworkers)).own.website, null)
assert.equal(splitContact(coworkers[1]!, new ContactSharing(coworkers)).foreign, null)

// Empresas hermanas comparten sitio con otro nombre de marca: queda.
const sisters = ['SAMILAR S A', 'SAMILAR SEGURIDAD LTDA', 'SAMILAR URUGUAY S.A.'].map((n, i) => doc(String(i), n, { website: 'serza.com.uy', websiteSource: 'googleMaps' }))
for (const s of sisters) assert.equal(splitContact(s, new ContactSharing(sisters)).foreign, null)

// Un apellido común no prueba de quién es el sitio. Dos juntos, sí. En el Estado el nombre común es parentesco.
const crowd = Array.from({ length: 45 }, (_, i) => doc(`c${i}`, `CASTRO ARNALDO JEFATURA ${i}`))
const at = (rut: string, name: string, website: string) => doc(rut, name, { website, websiteSource: 'googleMaps' })
const surname = ['VEGA CASTRO PEDRO', 'CERAMICAS CASTRO S A', 'CASTRO FRANCO JESUS', 'CASTRO DIAZ ANA'].map((n, i) => at(`s${i}`, n, 'castro.com.uy'))
const branches = ['ARNALDO C CASTRO S A', 'ARNALDO CASTRO CONSULTORES', 'ARNALDO CASTRO SRL', 'CASTRO ARNALDO SAS'].map((n, i) => at(`a${i}`, n, 'arnaldocastro.com.uy'))
const police = ['SALTO', 'RIVERA', 'ROCHA', 'FLORES'].map((n, i) => at(`p${i}`, `JEFATURA ${n}`, 'minterior.gub.uy'))
const town = new ContactSharing([...crowd, ...surname, ...branches, ...police])
for (const d of surname) assert.equal(splitContact(d, town).own.website, null, d.name)
for (const d of [...branches, ...police]) assert.equal(splitContact(d, town).foreign, null, d.name)

// Un RUT con dos grafías es una sola empresa.
const twice = [doc('213815180017', 'NOMBRE FANTASIA SA', { website: 'otramarca.uy', websiteSource: 'googleMaps' }), doc('213815180017', 'NOMBRE FANTASIA S.A.', { website: 'otramarca.uy', websiteSource: 'googleMaps' })]
for (const d of twice) assert.equal(splitContact(d, new ContactSharing(twice)).foreign, null)

// El sitio que la empresa declaró al registro no se toca, aunque lo compartan muchas.
const declared = ['ALFA SA', 'BETA SA', 'GAMMA SA'].map((n, i) => doc(String(i), n, { website: 'grupoxyz.uy', websiteSource: 'dei' }))
for (const d of declared) assert.equal(splitContact(d, new ContactSharing(declared)).foreign, null)

assert.equal(splitContact(doc('9', 'MICROCOSMOS S.A', { website: 'null', websiteSource: 'dei' }), sharing).own.website, null)

// Las redes de la plantilla no son de la empresa. Las propias sí, aunque la ficha esté repetida.
const net = (url: string) => ({ platform: 'instagram', url, label: '', source: 'website', sourceUrl: null }) as ContactFields['socialLinks'][number]
const wix = ['ALFA SA', 'BETA SA', 'GAMMA SA'].map((n, i) => doc(String(i), n, {
  socialLinks: [net('https://www.instagram.com/wixstudio'), net(`https://www.instagram.com/${n.split(' ')[0]!.toLowerCase()}uy`)],
}))
assert.deepEqual(splitContact(wix[1]!, new ContactSharing(wix)).own.socialLinks.map(l => l.url), ['https://www.instagram.com/betauy'])

console.log('contact-ownership: ok')
