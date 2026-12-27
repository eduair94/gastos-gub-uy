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

// En Wix el subdominio ya es la cuenta: todas sus páginas son del mismo dueño.
for (const paths of [['inicio', 'inicio', 'inicio'], ['inicio', 'contacto', 'equipo']]) {
  const rows = ['TARMA SA', 'LEMIFAR SA', 'BOOST SAS'].map((name, i) => doc(String(i + 10), name, {
    website: `https://estudiozeta.wixsite.com/${paths[i]}`, websiteSource: 'googleMaps',
    emails: [mail('zeta.contable@gmail.com', 'website', 'https://estudiozeta.wixsite.com/contacto')],
  }))
  const shared = new ContactSharing(rows)
  for (const r of rows) {
    const kept = splitContact(r, shared).own
    assert.deepEqual([kept.website, kept.emails], [null, []], `${r.name} no publica el contacto de su estudio contable (${paths.join()})`)
  }
}

// Cada paso: los buscadores escriben algo, la limpieza corre tres veces. Tiene que dar siempre lo mismo.
type Row = ContactFields & { foreignContact: NonNullable<ReturnType<typeof resplitContact>['foreign']> }
const clean = (row: Row, rest: ContactFields[], label: string): Row => {
  const once = (r: Row): Row => {
    const s = resplitContact(r, r.foreignContact, new ContactSharing([...rest, r]))
    return { ...r, ...s.own, foreignContact: s.foreign }
  }
  const first = once(row)
  const second = once(first)
  assert.deepEqual(second, first, `${label}: segunda corrida`)
  assert.deepEqual(once(second), first, `${label}: tercera corrida`)
  return first
}
const publishes = (row: ContactFields) => ({
  website: row.website, websitePhone: row.websitePhone, websiteAddress: row.websiteAddress, contactFormUrl: row.contactFormUrl,
  mapsUrl: row.mapsUrl, hours: row.hours, phone: row.phone, phones: row.phones.map(p => p.phone),
  emails: row.emails.map(e => e.email), links: row.socialLinks.map(l => l.url),
})
const net = (url: string, sourceUrl: string | null = null) => ({ platform: 'instagram', url, label: '', source: 'website', sourceUrl }) as ContactFields['socialLinks'][number]
const contacto = 'https://ferrere.com/es/contacto'
const dirty: Row = {
  ...tenant, websiteAddress: 'Zabala 1504', contactFormUrl: contacto, socialLinks: [net('https://instagram.com/estudio', contacto)],
  emails: [...tenant.emails, mail('recepcion.estudio@gmail.com', 'website', contacto), mail('ejemplo@misitio.com')], foreignContact: [],
}
const nothing = {
  website: null, websitePhone: null, websiteAddress: null, contactFormUrl: null, mapsUrl: null, hours: null,
  phone: '099 111 222', phones: ['099 111 222'], emails: ['elgood@adinet.com.uy'], links: [],
}
const pccompu = doc('3', 'PCCOMPU SRL', { website: 'https://pccompu.com.uy', websiteSource: 'googleMaps' })
const cowork = [doc('8', 'ZORZAL SA', { phones: [tel] }), doc('9', 'YACARE SA', { phones: [tel] })]
const mine = { website: 'https://elgood.com.uy', websiteSource: 'webSearch' as const, websitePhone: '2400 5000' }

for (const others of [[owner, pccompu], [owner, pccompu, ...cowork]]) {
  const start = clean(dirty, others, 'primera limpieza')
  assert.deepEqual(publishes(start), nothing)
  assert.equal(start.foreignContact.length, 1)

  // El buscador encuentra el sitio propio. Google Maps vuelve a traer la ficha del estudio.
  const own1 = { ...nothing, website: mine.website, websitePhone: mine.websitePhone }
  const listing = { mapsUrl: site.mapsUrl, hours: site.hours, phones: [tel, ...start.phones] }
  assert.deepEqual(publishes(clean({ ...start, ...mine }, others, 'sitio propio')), own1)
  const both = clean({ ...start, ...mine, ...listing }, others, 'sitio propio y ficha ajena')
  assert.deepEqual(publishes(both), own1)
  assert.ok(both.foreignContact.some(b => b.website === site.website), 'el sitio apartado no se pierde')

  // El segundo sitio también es ajeno.
  const wrong = clean({ ...start, website: 'https://pccompu.com.uy', websiteSource: 'webSearch', websitePhone: '2900 7777' }, others, 'segundo sitio ajeno')
  assert.deepEqual(publishes(wrong), nothing)
  assert.deepEqual(wrong.foreignContact.map(b => b.website), [site.website, 'https://pccompu.com.uy'])

  // Vuelven datos sueltos del estudio: uno repetido sin su origen y uno nuevo leído en su sitio.
  const bits = clean({
    ...start, ...mine, phones: [tel, ...start.phones],
    emails: [...start.emails, mail('recepcion.estudio@gmail.com'), mail('otra.mesa@gmail.com', 'website', contacto)],
    socialLinks: [net('https://instagram.com/Estudio'), net('https://instagram.com/estudio_uy', contacto)],
  }, others, 'datos sueltos')
  assert.deepEqual(publishes(bits), own1)

  // Los buscadores traen de nuevo lo mismo.
  const again = clean({ ...start, ...dirty, foreignContact: start.foreignContact }, others, 'recaída')
  assert.deepEqual(publishes(again), nothing)
  assert.equal(again.foreignContact.length, 1)
}

// El sitio cayó con la ficha de Google Maps, por el teléfono. Si la búsqueda web lo trae suelto, no vuelve.
const desked: Row = { ...doc('5', 'ALFA SA', { website: 'https://oficinas.uy', websiteSource: 'googleMaps', phones: [tel], mapsUrl: 'https://maps/z' }), foreignContact: [] }
const undesked = clean(desked, cowork, 'ficha de un cowork')
assert.equal(undesked.website, null)
assert.equal(clean({ ...undesked, website: 'https://oficinas.uy', websiteSource: 'webSearch' }, cowork, 'mismo sitio por otra vía').website, null)

// Si las otras dejan de mostrarlo, el bloque vuelve entero.
const start = clean(dirty, [owner], 'primera limpieza')
const alone = clean(start, [], 'sin otras')
assert.equal(alone.website, site.website)
assert.equal(alone.websiteAddress, 'Zabala 1504')
assert.deepEqual(alone.foreignContact.map(b => b.emails.map(e => e.email)), [['ejemplo@misitio.com']], 'el correo de plantilla no vuelve')

// Con el sitio propio publicado, el bloque del estudio no vuelve aunque nadie más lo muestre.
const settled = clean({ ...start, ...mine }, [owner], 'sitio propio')
assert.deepEqual(publishes(clean(settled, [], 'el estudio cambió de sitio')), publishes(settled))

// Un bloque sin sitio que se libera devuelve su ficha de Google Maps y su horario.
const official = clean({ ...doc('6', 'ALFA SA', { website: 'https://alfa.com.uy', websiteSource: 'dei', phones: [tel], mapsUrl: 'https://maps/7', hours: 'L a S' }), foreignContact: [] }, cowork, 'ficha ajena')
assert.deepEqual([official.website, official.mapsUrl, official.hours], ['https://alfa.com.uy', null, null])
const back = clean(official, [], 'ficha liberada')
assert.deepEqual([back.mapsUrl, back.hours, back.phones.length, back.foreignContact.length], ['https://maps/7', 'L a S', 1, 0])

// Una ficha con horario y sin dirección de Google Maps también lo guarda.
const noUrl = clean({ ...doc('6', 'ALFA SA', { phones: [tel], hours: 'L a S' }), foreignContact: [{ ...foreign!, website: null, websiteSource: null, mapsUrl: null, hours: null, emails: [], phones: [], websitePhone: null, socialLinks: [net('https://instagram.com/wixstudio')] }] },
  [...cowork, ...['X1 SA', 'X2 SA'].map((n, i) => doc(`x${i}`, n, { socialLinks: [net('https://instagram.com/wixstudio')] }))], 'sin dirección')
assert.equal(noUrl.hours, null)
assert.ok(noUrl.foreignContact.some(b => b.hours === 'L a S'))

// El correo propio se leyó primero en un sitio ajeno. Al leerlo en el propio, se publica.
const hosted = clean({
  ...doc('7', 'ALFA SA', { website: 'https://ferrere.com', websiteSource: 'googleMaps', emails: [mail('info@alfa.com.uy', 'website', contacto)] }), foreignContact: [],
}, [owner], 'correo en sitio ajeno')
assert.deepEqual(hosted.emails, [])
const home = clean({ ...hosted, website: 'https://alfa.com.uy', websiteSource: 'webSearch', emails: [mail('info@alfa.com.uy', 'website', 'https://alfa.com.uy/contacto')] }, [owner], 'correo en sitio propio')
assert.deepEqual(home.emails.map(e => e.email), ['info@alfa.com.uy'])

// Un buscador leyó la ficha antes de la limpieza y escribe después: trae los campos sueltos del estudio.
const race = { ...start, ...mine, websitePhone: dirty.websitePhone, websiteAddress: dirty.websiteAddress, contactFormUrl: contacto }
assert.deepEqual(publishes(clean(race, [owner], 'escritura cruzada')), { ...nothing, website: mine.website })
const samePhone = { ...race, phones: [...start.phones, { phone: dirty.websitePhone!, source: 'website' as const, sourceUrl: 'https://elgood.com.uy/contacto', confidence: 0.5 }] }
assert.equal(clean(samePhone, [owner], 'mismo teléfono en el sitio propio').websitePhone, dirty.websitePhone)

// Un segundo sitio ajeno no baja la cuenta del primero.
const three: Row[] = ['ALFA SA', 'BETA SA', 'OMEGA SA'].map((n, i) => ({ ...doc(`t${i}`, n, { website: 'cowork.uy', websiteSource: 'googleMaps' }), foreignContact: [] }))
const all = (rows: Row[]): Row[] => rows.map((r) => {
  const s = resplitContact(r, r.foreignContact, new ContactSharing([pccompu, ...rows]))
  return { ...r, ...s.own, foreignContact: s.foreign }
})
let rows = all(three)
rows[2] = { ...rows[2]!, website: 'https://pccompu.com.uy', websiteSource: 'webSearch' }
for (let run = 0; run < 3; run++) {
  rows = all(rows)
  assert.deepEqual(rows.map(r => r.website), [null, null, null], `corrida ${run}`)
}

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
const named = at('n0', 'CASTRO S.A.', 'castro.com.uy')
const town = new ContactSharing([...crowd, ...surname, ...branches, ...police, named])
for (const d of surname) assert.equal(splitContact(d, town).own.website, null, d.name)
for (const d of [...branches, ...police, named]) assert.equal(splitContact(d, town).foreign, null, d.name)

// Un RUT con dos grafías es una sola empresa.
const twice = [doc('213815180017', 'NOMBRE FANTASIA SA', { website: 'otramarca.uy', websiteSource: 'googleMaps' }), doc('213815180017', 'NOMBRE FANTASIA S.A.', { website: 'otramarca.uy', websiteSource: 'googleMaps' })]
for (const d of twice) assert.equal(splitContact(d, new ContactSharing(twice)).foreign, null)

// El sitio que la empresa declaró al registro no se toca, aunque lo compartan muchas.
const declared = ['ALFA SA', 'BETA SA', 'GAMMA SA'].map((n, i) => doc(String(i), n, { website: 'grupoxyz.uy', websiteSource: 'dei' }))
for (const d of declared) assert.equal(splitContact(d, new ContactSharing(declared)).foreign, null)

assert.equal(splitContact(doc('9', 'MICROCOSMOS S.A', { website: 'null', websiteSource: 'dei' }), sharing).own.website, null)

// Las redes de la plantilla no son de la empresa. Las propias sí, aunque la ficha esté repetida.
const wix = ['ALFA SA', 'BETA SA', 'GAMMA SA'].map((n, i) => doc(String(i), n, {
  socialLinks: [net('https://www.instagram.com/wixstudio'), net(`https://www.instagram.com/${n.split(' ')[0]!.toLowerCase()}uy`)],
}))
assert.deepEqual(splitContact(wix[1]!, new ContactSharing(wix)).own.socialLinks.map(l => l.url), ['https://www.instagram.com/betauy'])

// AGESIC hace los sitios de gub.uy: su correo del pie de página no es del organismo que publica la página.
const footer = (name: string) => splitContact(doc('70', name, { website: 'https://www.gub.uy/direccion-general-casinos', emails: [mail('info@agesic.gub.uy')] }), sharing).own
assert.equal(footer('DIRECCION GENERAL DE CASINOS').primaryEmail, null)
assert.equal(footer('DIRECCION GENERAL DE CASINOS').website, 'https://www.gub.uy/direccion-general-casinos')
assert.equal(footer('AGESIC').primaryEmail, 'info@agesic.gub.uy')

// Ese correo no retiene un bloque que ya es de la empresa.
const casinos = doc('70', 'DIRECCION GENERAL DE CASINOS')
const casinoBlock = { website: 'https://www.gub.uy/direccion-general-casinos', websiteSource: 'webSearch' as const, emails: [mail('info@agesic.gub.uy')], phones: [], websitePhone: '2915 0000', websiteAddress: null, contactFormUrl: null, socialLinks: [], mapsUrl: null, hours: null }
const freed = resplitContact(casinos, [casinoBlock], new ContactSharing([casinos]))
assert.equal(freed.own.website, 'https://www.gub.uy/direccion-general-casinos')
assert.equal(freed.own.websitePhone, '2915 0000')
assert.equal(freed.own.primaryEmail, null)

console.log('contact-ownership: ok')
