/** Qué hecho oficial abre un seguimiento, qué lee el modelo y qué texto no se publica. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { officialEvent, parseInfoRequests, parseNorms, presidenciaArticleText, type OfficialFact } from '../../shared/press/official'
import { forAi } from '../../app/server/utils/trackings'
import { callTool } from '../../packages/mcp/src/call'
import { NO_AI_OUTLETS } from '../../shared/press/outlets'
import { aboutTopic, coverage, slugOf, trackingFor } from '../../shared/press/open'
import { LEY_COMPETITIVIDAD as LAW } from '../../shared/press/seed/ley-competitividad'
import { isExcluded } from '../../shared/press/political'
import { withStored, type FoundNote } from '../../shared/press/update'
import { buildTexts, modelInput, needsModel, OPEN_QUESTIONS, sentencesOf } from '../../shared/press/verify-tracking'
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

// Tres pedidos de informes distintos no son un tema: «pedido», «informes» y el autor no cuentan.
const request = fact('Obras en la ruta 5', { kind: 'pedido-informes', summary: 'Pedido de informes de Gustavo Salle a MINISTERIO DE TRANSPORTE' })
assert.equal(coverage(request, ['el-pais', 'la-diaria', 'brecha'].map((o, i) => note(o, `Gustavo Salle hace un pedido de informes al ministerio ${i}`)), frequency), null)
assert.equal(coverage(request, ['el-pais', 'la-diaria', 'brecha'].map(o => note(o, 'Diputados preguntan por las obras de la ruta')), frequency)?.notes.length, 3)

// Una palabra que el archivo nunca usó no le saca el lugar a las que sí.
const long = fact('Poder Ejecutivo reglamenta procedimiento sancionatorio interadministrativo de combustibles y precios')
assert.equal(coverage(long, three, term => (/^(?:combustibles|precios)$/.test(term) ? 0.002 : 0))?.notes.length, 3)

// ── Un asunto penal o íntimo no abre un tema. El déficit fiscal sí ──
for (const title of ['Justicia indaga a un senador', 'Fiscal pidió imputar a un intendente', 'Procesaron a un exministro', 'Denuncian por acoso sexual a un diputado', 'Diputado investigado por abuso de funciones']) assert.ok(isExcluded({ title, section: null }), title)
for (const title of ['El déficit fiscal sube a 4,1 % del PIB', 'Senado votó la regla fiscal', 'Cambios en la política fiscal del gobierno']) assert.ok(!isExcluded({ title, section: null }), title)

// ── Un tema no se abre dos veces ──
const base: Tracking = { ...LAW, slug: 'combustibles', origin: 'automatico', status: 'publicado', officialKey: 'https://www.gub.uy/otra', events: [], lawNumber: null, matchTerms: found.matchTerms }
assert.equal(trackingFor(fuel, [base]), base)
assert.equal(trackingFor(fuel, [{ ...base, status: 'retirado' }])?.status, 'retirado', 'uno retirado no se reabre con otro hecho')
assert.equal(trackingFor(fuel, [{ ...base, status: 'propuesto' }]), undefined, 'uno rechazado no frena otro documento')
assert.ok(trackingFor(fuel, [{ ...base, status: 'propuesto', officialKey: fuel.key }]), 'el mismo documento no se le vuelve a pagar al modelo')
const withdrawn: Tracking = { ...base, status: 'retirado', events: [{ key: three[0]!.url, date: NOW, kind: 'prensa', text: three[0]!.title, sources: [{ name: 'El País', url: three[0]!.url }] }] }
assert.equal(trackingFor(fact('Decreto sobre combustibles y su precio: precios de enero', { kind: 'norma', key: 'https://x.uy/d.pdf' }), [withdrawn]), withdrawn, 'otro documento con dos palabras en común no lo reabre')
assert.equal(trackingFor(fact('Otro asunto', { key: 'https://x.uy/e.pdf' }), [withdrawn], [three[0]!]), withdrawn, 'una nota en común alcanza')
assert.equal(trackingFor(fact('Gobierno anuncia obras en la ruta 5', { key: 'https://x.uy/f.pdf' }), [withdrawn], []), undefined, 'una palabra suelta no es el mismo tema')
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

assert.match(input, /\[1\] El Poder Ejecutivo resolvió/)

// ── El modelo contesta con números: el resumen es una copia ──
const number = (es: string) => OPEN_QUESTIONS.findIndex(q => q.es.startsWith(es)) + 1
const good = buildTexts(official, { picks: [1, 2], unknowns: [number('Qué efecto')] })
assert.deepEqual(good.reasons, [])
assert.deepEqual(good.texts!.title, { es: fuel.title, en: fuel.title })
const [first, second] = sentencesOf(official.body)
assert.equal(good.texts!.summary.es, `Presidencia informó: «${first}» «${second}»`)
assert.equal(good.texts!.summary.en, `Presidencia reported, in Spanish: «${first}» «${second}»`)
assert.deepEqual(good.texts!.unknowns, [{ es: 'Qué efecto tiene en la práctica.', en: 'What effect it has in practice.' }])

// Una pregunta que el documento contesta no se publica, aunque el modelo la elija.
const answered = buildTexts(official, { picks: [1], unknowns: [number('Desde cuándo'), number('Cuánto cuesta')] }).texts!.unknowns.map(u => u.es)
assert.deepEqual(answered, ['Cuánto cuesta y quién lo paga.'], '«el decreto rige desde el 1 de enero»')
assert.deepEqual(new Set(OPEN_QUESTIONS.map(q => q.es)).size, OPEN_QUESTIONS.length)

// Una abreviatura no corta la cita, y una cita adentro de otra cambia de comillas.
assert.equal(sentencesOf('El Dr. Pérez firmó el decreto según la Ley N.° 18.211 de ese año. La norma rige en todo el territorio nacional desde enero.').length, 2)
const nested = buildTexts({ fact: fuel, body: 'El ministro sostuvo que es «una medida transitoria» para todo el país.' }, { picks: [1] })
assert.match(nested.texts!.summary.es, /es “una medida transitoria” para/)

// Una respuesta con otra forma no publica ni corta la corrida.
for (const answer of [{}, { picks: [], unknowns: [1] }, { picks: [99, -1, 1.5, '1', null], unknowns: [1] }, { picks: 'todas' }, { picks: { 0: 1 } }]) {
  const { texts, reasons } = buildTexts(official, answer)
  assert.ok(texts === null && reasons.length, JSON.stringify(answer))
}
// Una pregunta inválida no frena el tema: quedan las primeras de la lista que el documento no contesta.
for (const unknowns of [undefined, 'nada', [99, null, {}, 'x'], [number('Desde cuándo')]]) assert.ok(buildTexts(official, { picks: [1], unknowns }).texts!.unknowns.length, JSON.stringify(unknowns))
assert.equal(buildTexts({ fact: fuel, body: 'Un hombre murió en el hospital durante la tarde del martes pasado.' }, { picks: [1] }).texts, null, 'tema excluido')

// Una norma y un pedido de informes no pasan por el modelo ni se citan: sólo la ficha de la fuente.
assert.deepEqual([fuel, law, requests[0]!].map(needsModel), [true, false, false])
const norm = buildTexts({ fact: law, body: 'La presente ley entrarä en vigencia el 1 de enero. El director robó fondos públicos del organismo.' }, {})
assert.equal(norm.texts!.summary.es, 'Norma con fecha 24 de diciembre de 2026. Presidencia publicó el texto completo. El enlace está en la cronología.')
assert.ok(!norm.texts!.unknowns.some(u => u.es.startsWith('Desde cuándo')))
const letter = buildTexts({ fact: requests[0]!, body: 'El director robó fondos públicos del organismo durante todo el año pasado.' }, { picks: [1] })
assert.ok(letter.texts!.summary.es.includes(requests[0]!.title))
assert.deepEqual(letter.texts!.unknowns.map(u => u.es), ['Qué contesta el organismo.'])
for (const { texts } of [norm, letter]) assert.ok(!JSON.stringify(texts).includes('robó'))

// ── Dos medios piden que la IA no use su contenido ──
assert.deepEqual(NO_AI_OUTLETS, ['montevideo-portal', 'el-pueblo'])
const mixed = { ...LAW, events: [{ ...withdrawn.events[0]!, outletId: 'montevideo-portal' }, { ...withdrawn.events[0]!, key: 'b', outletId: 'el-pais' }, { ...LAW.events[0]! }] }
assert.equal(forAi(mixed).events.length, 2, 'un hecho oficial y los otros medios quedan')

void (async () => {
  const asked: { path: string, params: unknown }[] = []
  const api = { get: async (path: string, params?: unknown) => { asked.push({ path, params }); return { data: [] } }, post: async () => ({}) }
  await callTool(api as never, 'search_press', { q: 'combustibles' }, { site: 'https://x.uy' })
  assert.equal((asked[0]?.params as { para?: string } | undefined)?.para, 'ia', JSON.stringify(asked))
  console.log('✅ test-press-openings')
})().catch((error) => { console.error(error); process.exit(1) })
