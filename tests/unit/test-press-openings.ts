/** Qué hecho oficial abre un seguimiento, qué lee el modelo y qué texto no se publica. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { officialEvent, parseInfoRequests, parseNorms, presidenciaArticleText, type OfficialFact } from '../../shared/press/official'
import { aboutTopic, coverage, slugOf, trackingFor } from '../../shared/press/open'
import { LEY_COMPETITIVIDAD as LAW } from '../../shared/press/seed/ley-competitividad'
import { withStored, type FoundNote } from '../../shared/press/update'
import { modelInput, namesInHeadlines, verifyTracking, type TrackingTexts } from '../../shared/press/verify-tracking'
import type { Tracking } from '../../shared/types/tracking'

const fixture = (name: string) => readFileSync(join(__dirname, '../fixtures/press', name), 'utf8')

// ── Los lectores, con páginas reales guardadas el 31-12-2026 ──
const norms = parseNorms(fixture('normativa.html'))
assert.deepEqual(norms.map(n => n.lawNumber), ['20589', '20587', '20584'])
const law = norms[2]!
assert.equal(law.title, 'Ley N° 20.584. Ley de Competitividad y Reducción del Costo de Vida')
assert.equal(law.key, 'https://medios.presidencia.gub.uy/legal/2026/leyes/12/cons_min_462.pdf')
assert.equal(law.date.toISOString(), '2026-12-24T15:00:00.000Z')
assert.deepEqual(parseNorms('<html>403</html>'), [])

const requests = parseInfoRequests(JSON.parse(fixture('pedidos-informes.json')), new Date('2026-12-20T00:00:00Z'))
assert.equal(requests.length, 2, 'los viejos quedan afuera')
assert.ok(requests.every(r => /^Pedido de informes de .+ a [A-Z]/.test(r.summary)))
assert.deepEqual(parseInfoRequests([{ Tema: 'X', Fecha: '2026/12/28' }], new Date(0)), [], 'sin oficio no hay fuente')
assert.match(officialEvent(requests[0]!).text, /^Pedido de informes de .+: «.+»$/)

const article = presidenciaArticleText(fixture('presidencia-noticia.html'))
assert.match(article, /^El Sistema Nacional de Emergencias/)
assert.match(article, /1\.310 camas plásticas/)
assert.ok(!/Compartir|Facebook|Reportar/.test(article), 'sin botones')
assert.equal(presidenciaArticleText('<p>otra página</p>'), '')

// ── Qué abre un tema ──
const NOW = new Date('2026-12-31T12:00:00Z')
const note = (outletId: string, title: string, section: string | null = null): FoundNote =>
  ({ outletId, sourceType: 'prensa', title, url: `https://x.uy/${outletId}/${slugOf(title)}`, section, publishedAt: NOW, firstSeenAt: NOW })
const fact = (title: string, extra: Partial<OfficialFact> = {}): OfficialFact =>
  ({ key: 'https://www.gub.uy/x', kind: 'presidencia', date: NOW, title, summary: '', sourceName: 'Presidencia', lawNumber: null, ...extra })
const share: Record<string, number> = { gobierno: 0.1, ley: 0.1, proyecto: 0.05, precios: 0.03 }
const frequency = (term: string) => share[term] ?? 0.002

const fuel = fact('Gobierno no aumenta precios de los combustibles en enero de 2027')
const three = [
  note('el-pais', 'Gobierno mantiene los precios de los combustibles'),
  note('la-diaria', 'Combustibles: el gobierno no toca los precios'),
  note('el-observador', 'Precios de combustibles sin cambios en enero'),
]
const found = coverage(fuel, three, frequency)!
assert.equal(found.notes.length, 3)
assert.deepEqual(found.matchTerms.map(t => t.term).sort(), ['combustibles', 'gobierno', 'precios'], 'sólo las palabras que usaron dos dueños')
assert.equal(coverage(fuel, three.slice(0, 2), frequency), null, 'dos dueños no alcanzan')
assert.equal(coverage(fuel, [three[0]!, note('busqueda', 'Combustibles y precios del gobierno'), note('telemundo', 'Combustibles: precios del gobierno')], frequency), null, 'Búsqueda y Telemundo son un dueño')
assert.equal(coverage(fuel, [three[0]!, note('la-diaria', 'Enero de combustibles'), note('el-observador', 'Precios en enero')], frequency), null, 'tres pares distintos son tres temas')
assert.equal(coverage(fuel, three.map(n => ({ ...n, sourceType: 'oficial' as const })), frequency), null, 'Presidencia no se confirma a sí misma')
assert.equal(coverage(fuel, three.map(n => ({ ...n, section: 'mundo' })), frequency), null)
assert.equal(coverage(fact('Bomberos por temporal en Salto'), ['el-pais', 'la-diaria', 'brecha'].map(o => note(o, 'Temporal en Salto')), frequency), null, 'sin política no es un seguimiento')
assert.equal(coverage(fact('Condena por homicidio de un ministro'), three, frequency), null, 'tema excluido')

// ── Un tema no se abre dos veces ──
const base: Tracking = { ...LAW, slug: 'combustibles', origin: 'automatico', status: 'publicado', officialKey: 'https://www.gub.uy/otra', events: [], lawNumber: null, matchTerms: found.matchTerms }
assert.equal(trackingFor(fuel, [base]), base)
assert.equal(trackingFor(fuel, [{ ...base, status: 'retirado' }])?.status, 'retirado', 'uno retirado no se reabre con otro hecho')
assert.equal(trackingFor(fuel, [{ ...base, status: 'propuesto' }]), undefined, 'uno rechazado no frena otro documento')
assert.ok(trackingFor(fuel, [{ ...base, status: 'propuesto', officialKey: fuel.key }]), 'el mismo documento no se le vuelve a pagar al modelo')
assert.equal(trackingFor(law, [LAW]), LAW, 'el curado ya cita esa ley')
assert.ok(aboutTopic(fact('Decreto que reglamenta la Ley N° 20.584', { kind: 'norma' }), LAW))
assert.ok(!aboutTopic(norms[1]!, LAW))

// Una norma que sumó el código no se pierde cuando el repo vuelve a mandar los textos.
const decree = officialEvent(fact('Decreto reglamentario', { kind: 'norma', key: 'https://medios.presidencia.gub.uy/d.pdf' }))
assert.ok(withStored(LAW, { ...LAW, events: [decree, ...LAW.events] }).events.some(e => e.key === decree.key))

// ── El modelo lee sólo el documento oficial ──
const official = {
  fact: fuel,
  body: 'El Poder Ejecutivo resolvió mantener los precios de los combustibles en enero de 2027. La nafta súper queda en $ 78,38 por litro. '
    + 'El Ministerio de Industria, Energía y Minería informó que el decreto rige desde el 1 de enero. Ancap aplica 3 ajustes por año.',
}
const input = modelInput(official)
for (const n of three) assert.ok(!input.includes(n.title), 'ningún titular de un medio llega al modelo')
for (const outlet of ['El País', 'la diaria', 'El Observador', 'x.uy']) assert.ok(!input.includes(outlet))

// ── El verificador: un texto bueno y un rechazo por regla ──
const good: TrackingTexts = {
  title: { es: 'Precios de los combustibles en enero de 2027', en: 'Fuel prices in January 2027' },
  question: { es: '¿Cambian los precios de los combustibles en enero?', en: 'Do fuel prices change in January?' },
  summary: {
    es: 'Presidencia informó que los precios no cambian en enero. La nafta súper queda en $ 78,38 por litro.',
    en: 'Presidencia reported that prices do not change in January. Petrol stays at $ 78.38 per litre.',
  },
  unknowns: [{ es: 'El documento no dice cuándo es el próximo ajuste.', en: 'The document does not say when the next adjustment is.' }],
}
assert.deepEqual(verifyTracking(good, official), [])

const rejects = (change: Partial<TrackingTexts>, reason: RegExp, name: string) => {
  const reasons = verifyTracking({ ...good, ...change }, official)
  assert.ok(reasons.some(r => reason.test(r)), `${name}: ${JSON.stringify(reasons)}`)
}
const summary = (es: string) => ({ summary: { es: `Presidencia informó que los precios no cambian. ${es}`, en: good.summary.en } })
const summaryEn = (en: string) => ({ summary: { es: good.summary.es, en: `Presidencia reported that prices do not change. ${en}` } })

rejects(summary('La nafta queda en $ 79,38.'), /cifra 79\.38/, 'cifra inventada')
rejects(summary('La nafta queda en $ 7838.'), /cifra 7838/, 'la coma cambia la cifra')
rejects(summaryEn('Petrol stays at $ 78,38.'), /signo decimal/, 'coma decimal en inglés')
rejects(summary('Lo fija el artículo 139.'), /cifra 139/, 'número de artículo')
rejects(summary('Ancap aplica 4 ajustes por año.'), /cifra 4/, 'una sola cifra')
rejects(summary('Ancap aplica cuatro ajustes por año.'), /cifra 4/, 'cifra en palabras')
rejects(summary('El impuesto es la mitad del precio.'), /proporción/, 'proporción')
rejects(summary('El precio lo firmó Gabriel Oddone.'), /«Oddone» no está/, 'persona')
rejects(summary('Orsi firmó el decreto.'), /«Orsi» no está/, 'persona al comienzo de la frase')
const names = namesInHeadlines(['El ministro Zubía cambia de cargo', 'Cambia el tiempo en Montevideo con lluvia', 'MINISTRO ZUBÍA CAMBIA', 'La lluvia vuelve'])
assert.deepEqual([...names].sort(), ['montevideo', 'zubia'])
const zubia = { ...good, ...summary('Zubía firmó el decreto.') }
assert.deepEqual(verifyTracking(zubia, official, names), ['es: «Zubía» no está en el texto oficial'])
rejects(summary('OSE aplica el ajuste.'), /«OSE» no está/, 'sigla al comienzo de la frase')
rejects(summary('Lo definió la Oficina de Planeamiento.'), /«Oficina» no está/, 'organismo')
rejects(summaryEn('The Ministry of Tourism signed it.'), /«Tourism» no está/, 'organismo traducido que no está')
rejects(summary('La oposición conoce el decreto.'), /nombra «oposicion»/, 'bloque en minúscula')
rejects(summary('Un diputado votó en contra.'), /cómo votó/, 'voto')
rejects(summaryEn('One senator voted against it.'), /cómo votó/, 'voto en inglés')
rejects(summary('El ajuste es ilegal.'), /dicta un fallo/, 'fallo')
rejects(summaryEn('The change is unlawful.'), /opina/, 'fallo en inglés')
rejects(summary('Es una medida histórica y polémica.'), /opina/, 'opinión')
rejects(summary('Lo hizo para favorecer a las empresas.'), /intención/, 'intención')
rejects(summaryEn('It was done in order to help companies.'), /intención/, 'intención en inglés')
rejects(summary('Un hombre murió.'), /tema excluido/, 'tema excluido')
rejects({ unknowns: [] }, /falta saber/, 'sin lo que falta saber')
rejects({ question: { es: 'Los precios de los combustibles.', en: good.question.en } }, /no es una pregunta/, 'pregunta')
rejects({ summary: { es: 'Los precios no cambian en enero. La nafta queda igual.', en: good.summary.en } }, /de quién es/, 'sin fuente')
rejects({ title: { es: good.title.es, en: '' } }, /en\.title/, 'falta el inglés')
// Una respuesta con otra forma se rechaza. No corta la corrida.
assert.ok(verifyTracking({} as TrackingTexts, official).length > 3)

console.log('✅ test-press-openings')
