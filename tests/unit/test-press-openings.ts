/** Qué hecho oficial abre un seguimiento, qué lee el modelo y qué texto no se publica. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { officialEvent, parseInfoRequests, parseNorms, presidenciaArticleText, type OfficialFact } from '../../shared/press/official'
import { forAi } from '../../app/server/utils/trackings'
import { callTool } from '../../packages/mcp/src/call'
import { NO_AI_OUTLETS } from '../../shared/press/outlets'
import { noteMatches, properNames } from '../../shared/press/match'
import { aboutTopic, coverage as findCoverage, slugOf, trackingFor as findTracking } from '../../shared/press/open'
import { LEY_COMPETITIVIDAD as LAW } from '../../shared/press/seed/ley-competitividad'
import { isExcluded } from '../../shared/press/political'
import { advance, withStored, type FoundNote } from '../../shared/press/update'
import { buildTexts, isExcludedDocument, modelInput, needsModel, OPEN_QUESTIONS, sentencesOf } from '../../shared/press/verify-tracking'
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
const noName = () => false
const coverage = (f: OfficialFact, notes: FoundNote[], freq = frequency, isName: (term: string) => boolean = noName) => findCoverage(f, notes, freq, isName)
const trackingFor = (f: OfficialFact, trackings: Tracking[], notes: FoundNote[] = []) => findTracking(f, trackings, notes, frequency)

const fuel = fact('Gobierno no aumenta precios de los combustibles en enero de 2027')
const three = [
  note('el-pais', 'Gobierno mantiene los precios de los combustibles'),
  note('la-diaria', 'Combustibles: el gobierno no toca los precios'),
  note('el-observador', 'Precios de combustibles sin cambios en enero'),
]
const found = coverage(fuel, three, frequency)!
assert.equal(found.notes.length, 3)
assert.deepEqual(found.matchTerms.map(t => t.term).sort(), ['combustibles', 'precios'], 'sólo las palabras que usaron dos dueños. «Gobierno» y «enero» no son un tema')
assert.equal(coverage(fuel, three.slice(0, 2), frequency), null, 'dos dueños no alcanzan')
assert.equal(coverage(fuel, [three[0]!, note('busqueda', 'Combustibles y precios del gobierno'), note('telemundo', 'Combustibles: precios del gobierno')], frequency), null, 'Búsqueda y Telemundo son un dueño')
assert.equal(coverage(fuel, [three[0]!, note('la-diaria', 'Enero de combustibles'), note('el-observador', 'Precios en enero')], frequency), null, 'tres pares distintos son tres temas')
assert.equal(coverage(fuel, three.map(n => ({ ...n, sourceType: 'oficial' as const })), frequency), null, 'Presidencia no se confirma a sí misma')
assert.equal(coverage(fuel, three.map(n => ({ ...n, section: 'mundo' })), frequency), null)
assert.equal(coverage(fact('Bomberos por temporal en Salto'), ['el-pais', 'la-diaria', 'brecha'].map(o => note(o, 'Temporal en Salto')), frequency), null, 'sin política no es un seguimiento')
assert.equal(coverage(fact('Condena por homicidio de un ministro'), three, frequency), null, 'tema excluido')

// Un pedido de informes es lo que sospecha un legislador: no abre un tema.
const request = fact('Obras en la ruta 5', { kind: 'pedido-informes', summary: 'Pedido de informes de Gustavo Salle a MINISTERIO DE TRANSPORTE' })
assert.equal(coverage(request, ['el-pais', 'la-diaria', 'brecha'].map(o => note(o, 'Diputados preguntan por las obras de la ruta 5')), frequency), null)

// Un lugar y quien gobierna no son un tema.
const salto = fact('Gobierno entregó 40 viviendas en Salto')
assert.equal(coverage(salto, [note('el-pais', 'Gobierno interviene el hospital de Salto'), note('la-diaria', 'Salto: paro del citrus y reunión con el gobierno'), note('el-observador', 'Gobierno y 200 despidos en Salto')], frequency), null)
assert.equal(coverage(salto, ['el-pais', 'la-diaria', 'brecha'].map(o => note(o, `Ministra inauguró viviendas en Salto`)), frequency), null, 'una sola palabra no alcanza')
// Tres medios sin dueño confirmado cuentan como uno.
assert.equal(coverage(fuel, ['telenoche', 'subrayado', 'montevideo-portal'].map(o => note(o, 'Gobierno mantiene el precio de los combustibles')), frequency), null)
// Un medio que lo cuenta como una muerte o una causa penal frena el tema.
assert.equal(coverage(fuel, [...three, note('brecha', 'Combustibles y precios: la denuncia penal contra el ministro')], frequency), null)

// También si la nota comparte una sola palabra rara: la denuncia puede no decir «precios».
assert.equal(coverage(fuel, [...three, note('brecha', 'Denuncia penal por la compra de combustibles')]), null)
assert.ok(coverage(fuel, [...three, note('brecha', 'Denuncian a un gerente por los precios de un club')]), '«precios» la usa todo el archivo')

// ── El nombre y el apellido de una persona no son un tema. Una ciudad tampoco ──
const archive = ['El ministro Gabriel Oddone habló del dólar', 'Reunión en Fray Bentos por el puente', 'Qué dijo Gabriel Oddone', 'Cruce por la ley de competitividad', 'Vuelve a Fray Bentos la muestra', 'Suben los combustibles y los precios', 'Ley de Competitividad: qué cambia', 'La competitividad, otra vez']
const isName = properNames(archive)
assert.deepEqual(['gabriel', 'oddone', 'fray', 'bentos', 'dolar', 'puente', 'competitividad', 'combustible', 'combustibles'].map(isName), [true, true, true, true, false, false, false, false, false])
assert.ok(isName('desconocida'), 'ante la duda es un nombre')
assert.ok(properNames(['Combustibles: suben hoy', '«Combustibles» y más'])('combustibles'), 'la primera palabra no dice nada')
const byName = ['el-pais', 'la-diaria', 'brecha'].map((o, i) => note(o, ['Gabriel Oddone viajó a Washington', 'El ministro Gabriel Oddone dio una charla', 'Gabriel Oddone y la oposición'][i]!))
assert.equal(coverage(fact('Ministro Gabriel Oddone disertó en un foro'), byName, frequency, isName), null)
const byCity = ['el-pais', 'la-diaria', 'brecha'].map((o, i) => note(o, ['Intendencia multa a un comercio en Fray Bentos', 'Ministerio abre una oficina en Fray Bentos', 'Fray Bentos: reunión de ediles'][i]!))
assert.equal(coverage(fact('Presidente visitó Fray Bentos'), byCity, frequency, isName), null)
const post = ['el-pais', 'la-diaria', 'brecha'].map((o, i) => note(o, ['El canciller Lubetkin viajó a Ginebra', 'Canciller Lubetkin recibió a embajadores', 'Oposición cita al canciller Lubetkin'][i]!))
assert.equal(coverage(fact('Canciller Lubetkin participó en un encuentro regional'), post), null, 'un cargo y un apellido son una persona')
const surname = ['el-pais', 'la-diaria', 'brecha'].map((o, i) => note(o, ['El senador Charles Carrera viajó', 'Charles Carrera y la oposición', 'Qué dijo el diputado Charles Carrera'][i]!))
assert.equal(coverage(fact('Presidencia recibió a Charles Carrera'), surname), null, '«carrera» es un apellido si va pegada a otro nombre')
const dollar = ['el-pais', 'la-diaria', 'brecha'].map(o => note(o, 'El ministro Gabriel Oddone defendió la compra de dólares'))
const withName = coverage(fact('Gabriel Oddone explicó la compra de dólares'), dollar, frequency, t => isName(t) && t !== 'compra')!
assert.deepEqual(withName.matchTerms.map(t => t.term).sort(), ['compra', 'dolares'], 'el tema no guarda el nombre')
assert.ok(!noteMatches({ title: 'Gabriel Oddone viajó a Washington', section: null }, withName.matchTerms), 'otra nota sobre la persona no entra')

// ── Una raíz corta tiene que ser igual ──
const networks = fact('Gobierno regula las redes y los buses')
assert.equal(coverage(networks, ['el-pais', 'la-diaria', 'brecha'].map(o => note(o, 'Gobierno busca una reducción del gasto'))), null, '«redes» no es «reducción» ni «buses» es «busca»')
assert.equal(coverage(networks, ['el-pais', 'la-diaria', 'brecha'].map(o => note(o, 'Gobierno: una red de buses nueva')))?.notes.length, 3, 'el singular sí')

const health = ['el-pais', 'la-diaria', 'brecha']
assert.equal(coverage(fact('Gobierno presentó la canasta rural'), health.map(o => note(o, 'Ministra saludó a canasteros rurales'))), null)
assert.equal(coverage(fact('Gobierno devuelve plata a jubilados'), health.map(o => note(o, 'Ministerio lanza plataforma de jubilados'))), null, '«plata» no es «plataforma»')
// La palabra de más también frena: el subsidio al supergás es de Ancap, y Ancap está en una causa.
const gas = health.map(o => note(o, 'Gobierno cambia el subsidio al supergás de Ancap'))
assert.ok(coverage(fact('Nuevo subsidio al supergás de Ancap'), gas))
assert.equal(coverage(fact('Nuevo subsidio al supergás de Ancap'), [...gas, note('busqueda', 'Fiscalía investiga corrupción en Ancap')]), null)

assert.ok(!noteMatches({ title: 'Cuánto importa el decreto', section: null }, [{ term: 'importe', rare: true }, { term: 'decreto', rare: false }]))
assert.ok(noteMatches({ title: 'Una importadora pide el registro', section: null }, [{ term: 'importador', rare: true }, { term: 'registro', rare: false }]))

// Una palabra que el archivo nunca usó no le saca el lugar a las que sí.
const long = fact('Poder Ejecutivo reglamenta procedimiento sancionatorio interadministrativo de combustibles y precios')
assert.equal(coverage(long, three, term => (/^(?:combustibles|precios)$/.test(term) ? 0.002 : 0))?.notes.length, 3)

// ── Un asunto penal o íntimo no abre un tema. El déficit fiscal sí ──
const PRIVATE = ['Justicia indaga a un senador', 'Fiscal pidió imputar a un intendente', 'Procesaron a un exministro', 'Denuncian por acoso sexual a un diputado', 'Diputado investigado por abuso de funciones',
  'Presuntas irregularidades en el proceso de tenencia provisoria y de adopción de un niño', 'Presunto conflicto de interés vinculado al subsecretario del Ministerio de Ambiente',
  'Gobierno decreta duelo nacional por el expresidente', 'Orsi se somete a estudios médicos', 'Allanamientos en Artigas por lavado de activos', 'Allanaron la sede del gobierno de Salto por presunta corrupción', 'Coimas en una intendencia',
  'Ministro sufrió un infarto', 'Senador permanece en CTI', 'Causa penal contra un jerarca', 'El senador y su esposa viajaron', 'Accidente en ruta 5 con un ministro',
  'Muere el expresidente', 'Mueren dos jerarcas', 'Matan a un edil', 'Funeral de Estado para el exsenador', 'Exequias del exministro', 'Honras fúnebres en el Palacio Legislativo', 'El último adiós al exintendente', 'Gobierno expresa su profundo pesar',
  'El ministro declaró ante la Justicia', 'Sentencia contra un intendente', 'Diputado acusado de violencia doméstica', 'Senadora con problemas de salud', 'Ministro con una enfermedad grave', 'El presidente sufrió una arritmia', 'La salud de Orsi',
  'Presidente Orsi fue operado con éxito', 'Ministra renunció por motivos de salud', 'Gobierno repudia atentado contra edil de Rivera', 'Balearon la casa de un edil', 'Internaron al ministro', 'Hospitalizaron a un senador', 'Senador en cuidados intensivos', 'Ministra inicia quimioterapia', 'Exintendente encarcelado', 'Senado vota el desafuero de un senador', 'Extorsión a un diputado', 'Balazos contra una sede', 'Golpiza a un edil', 'Hirieron a un policía', 'Hallaron el cuerpo de un jerarca', 'La autopsia del exministro', 'Demandan al intendente', 'La esposa del ministro viajó', 'El hijo del presidente', 'Orsi despidió a un militante',
  'Internan al presidente', 'Operan al presidente', 'Velan al exsenador', 'Despiden al exministro', 'Hijo del presidente viajó', 'Esposa de un ministro', 'Ministro citado por fiscal Ferrero', 'Edil golpeó a un vecino', 'Embargan a un intendente', 'Juzgan a un exjerarca', 'Prisión domiciliaria para un exedil', 'Condena por trata de personas', 'Sustracciones realizadas a personal militar']
for (const title of PRIVATE) assert.ok(isExcluded({ title, section: null }), title)
for (const section of ['Justicia', 'Judiciales', 'Seguridad', 'Policiales']) assert.ok(isExcluded({ title: 'Ministro dio una conferencia', section }), section)
for (const title of ['El déficit fiscal sube a 4,1 % del PIB', 'Senado votó la regla fiscal', 'Cambios en la política fiscal del gobierno', 'Gobierno no aumenta precios de los combustibles', 'Senado aprobó la ley de competitividad', 'Ley de Presupuesto: qué votó Diputados', 'Interpelación al ministro de Economía por el dólar', 'Decreto que aprueba las tarifas de UTE', 'A pesar del déficit, sube el gasto', 'Por supuesto que habrá ley, dijo el ministro', 'El diagnóstico del gobierno sobre la vivienda', 'La justicia social según el ministro', 'Producto bruto interno creció 2 %', 'Ministerio del Interior presentó el presupuesto', 'El balance del año del gobierno', 'Operadores turísticos piden cambios en la ley',
  'Cooperación internacional para el riego', 'El precio internacional del petróleo bajó', 'Se trata de una inversión de 20 millones', 'Licencia para los padres', 'Plan para las madres jefas de hogar', 'Ayuda a los hijos de trabajadores rurales', 'Aumenta la demanda por empleo', 'Conexión domiciliaria al saneamiento', 'La embajada y el puerto', 'Ministro habló del golpe de calor']) assert.ok(!isExcluded({ title, section: null }), title)

// ── Un tema no se abre dos veces ──
const base: Tracking = { ...LAW, slug: 'combustibles', origin: 'automatico', status: 'publicado', officialKey: 'https://www.gub.uy/otra', events: [], lawNumber: null, matchTerms: found.matchTerms }
assert.equal(trackingFor(fuel, [base]), base)
assert.equal(trackingFor(fuel, [{ ...base, status: 'retirado' }])?.status, 'retirado', 'uno retirado no se reabre con otro hecho')
assert.equal(trackingFor(fuel, [{ ...base, status: 'propuesto' }]), undefined, 'uno rechazado no frena otro documento')
assert.ok(trackingFor(fuel, [{ ...base, status: 'propuesto', officialKey: fuel.key }]), 'el mismo documento no se le vuelve a pagar al modelo')
const withdrawn: Tracking = { ...base, status: 'retirado', events: [{ key: three[0]!.url, date: NOW, kind: 'prensa', text: three[0]!.title, sources: [{ name: 'El País', url: three[0]!.url }] }] }
assert.equal(trackingFor(fact('Decreto sobre combustibles y su precio: precios de enero', { kind: 'norma', key: 'https://x.uy/d.pdf' }), [withdrawn]), withdrawn, 'otro documento con dos palabras en común no lo reabre')
const february = fact('Gobierno mantiene el precio del combustible en febrero', { key: 'https://x.uy/g' })
assert.equal(trackingFor(february, [withdrawn], [note('el-pais', 'El combustible no cambia en febrero')]), withdrawn, 'el singular y el plural son la misma palabra')
assert.equal(trackingFor(fact('Nuevo impuesto a los combustibles', { key: 'https://x.uy/h' }), [withdrawn]), withdrawn, 'contra uno retirado alcanza una palabra rara')
const renamed: Tracking = { ...withdrawn, matchTerms: [], title: { es: 'Gobierno fija la tarifa de Ancap para las garrafas', en: '' } }
assert.equal(trackingFor(fact('Cambia el subsidio a la garrafa', { key: 'https://x.uy/i' }), [renamed]), renamed, 'el título de uno retirado también cuenta')
const told: Tracking = { ...renamed, title: { es: 'Otro título', en: '' }, question: { es: '', en: '' }, events: [{ ...withdrawn.events[0]!, text: 'Supergás: la garrafa sube con el subsidio' }] }
assert.equal(trackingFor(fact('Cambia el subsidio a la garrafa', { key: 'https://x.uy/j' }), [told]), told, 'y sus hechos, con dos palabras')
assert.equal(trackingFor(fact('Garrafas: nuevo envase', { key: 'https://x.uy/k' }), [told]), undefined, 'una sola palabra de un hecho no alcanza')
const floods: Tracking = { ...withdrawn, title: { es: 'Personas desplazadas', en: '' }, question: { es: '', en: '' }, events: [], matchTerms: [{ term: 'desplazadas', rare: true }, { term: 'inundaciones', rare: false }] }
assert.equal(trackingFor(fact('Gobierno anuncia subsidio para productores afectados por inundaciones', { key: 'https://x.uy/l' }), [floods]), floods, 'la palabra más usada del tema también cuenta')
// Uno rechazado por su contenido frena otro documento del mismo asunto durante un mes.
const refused: Tracking = { ...floods, status: 'propuesto', rejectedReasons: ['toca un tema excluido'], openedAt: NOW }
const byDecree = fact('Decreto de emergencia por inundaciones', { kind: 'norma', key: 'https://x.uy/m.pdf' })
assert.equal(trackingFor(byDecree, [refused]), refused)
assert.equal(trackingFor(byDecree, [{ ...refused, openedAt: new Date('2026-10-01T00:00:00Z') }]), undefined)
assert.equal(trackingFor(byDecree, [{ ...refused, rejectedReasons: ['no eligió ninguna oración del documento'] }]), undefined)
assert.equal(trackingFor(fact('Otro asunto', { key: 'https://x.uy/e.pdf' }), [withdrawn], [three[0]!]), withdrawn, 'una nota en común alcanza')
assert.equal(trackingFor(fact('Gobierno anuncia obras en la ruta 5', { key: 'https://x.uy/f.pdf' }), [withdrawn], []), undefined, 'una palabra suelta no es el mismo tema')
assert.equal(trackingFor(law, [LAW]), LAW, 'el curado ya cita esa ley')
assert.ok(aboutTopic(fact('Decreto que reglamenta la Ley N° 20.584', { kind: 'norma' }), LAW))
assert.ok(!aboutTopic(norms[1]!, LAW))
assert.ok(!aboutTopic(fact('Presuntas irregularidades en la Ley N° 20.584', { kind: 'pedido-informes' }), LAW), 'un tema excluido no entra en la cronología')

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

// La primera apertura real publicó «Desde cuándo rige» con un comunicado que lo decía dos veces.
for (const body of ['A partir del viernes 1.° de enero continuarán los valores.', 'Continuarán vigentes los siguientes valores.', 'Los precios se mantendrán durante enero de 2027.']) {
  assert.ok(!buildTexts({ fact: fuel, body: `El Ministerio de Industria informó los precios de los combustibles. ${body}` }, { picks: [1], unknowns: [number('Desde cuándo')] }).texts!.unknowns.some(u => u.es === 'Desde cuándo rige.'), body)
}
const question = (es: string) => ({ es: OPEN_QUESTIONS[number(es) - 1]!.es, en: '' })
const opened: Tracking = { ...base, summary: { es: 'Presidencia informó: «Los precios se mantendrán durante enero de 2027.»', en: '' }, unknowns: [question('Desde cuándo'), question('Qué efecto')] }
assert.deepEqual(advance(opened, [], [], NOW).unknowns.map(u => u.es), ['Qué efecto tiene en la práctica.'], 'la corrida siguiente saca la que ya está contestada')
assert.deepEqual(advance({ ...opened, unknowns: [question('Desde cuándo')] }, [], [], NOW).unknowns.map(u => u.es), ['Qué efecto tiene en la práctica.'], 'la lista no queda vacía')
assert.deepEqual(advance({ ...opened, origin: 'curado' }, [], [], NOW).unknowns, opened.unknowns)

// Media oración puede decir lo contrario: una abreviatura, una sigla o una inicial no cortan la cita.
for (const sentence of [
  'El decreto permite importar vehículos usados desde EE.UU. sólo cuando el Ministerio de Industria lo autorice.',
  'El decreto permite importar vehículos usados desde EE.UU. Sólo el Ministerio de Industria lo puede autorizar.',
  'La norma alcanza a las empresas constituidas como S.A. y excluye a las cooperativas de producción.',
  'El programa tiene un costo de aprox. 500 millones de pesos y no alcanza a todo el país.',
  'El proyecto de la Arq. Silva alcanza a los edificios de la calle Bvar. Artigas y a otros dos.',
  'El decreto obliga a los Sres. Directores y al Tte. Rodríguez a presentar el informe cada mes.',
  'El Dr. Pérez firmó el decreto según la Ley N.° 18.211, que rige desde ese año en todo el país.',
  'La resolución lleva la firma de J. Pérez y rige en todo el territorio nacional desde enero.',
]) assert.deepEqual(sentencesOf(`${sentence} La norma rige en todo el territorio nacional desde enero.`)[0], sentence)
assert.deepEqual(sentencesOf('El gobierno informó que rigen los siguientes valores máximos: Nafta Súper: 87,01 pesos por litro.'), [], 'una lista cortada')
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

// El documento entero decide si el tema está excluido, no sólo las oraciones elegidas.
assert.equal(buildTexts({ fact: fuel, body: `${official.body} La Justicia investiga a un jerarca por corrupción en la compra del petróleo.` }, { picks: [1] }).texts, null)

// Se sabe antes de pagar la llamada, y el motivo queda escrito aunque el modelo no conteste.
const crime = { fact: fuel, body: `${official.body} La Justicia investiga la compra del petróleo.` }
assert.ok(isExcludedDocument(crime) && !isExcludedDocument(official))
assert.deepEqual(buildTexts(crime, {}).reasons, ['toca un tema excluido'])

// Una norma no pasa por el modelo ni se cita: sólo la ficha de la fuente.
assert.deepEqual([fuel, law].map(needsModel), [true, false])
const norm = buildTexts({ fact: law, body: 'La presente ley entrarä en vigencia el 1 de enero. El director robó fondos públicos del organismo.' }, {})
assert.equal(norm.texts!.summary.es, 'Norma con fecha 24 de diciembre de 2026. Presidencia publicó el texto completo. El enlace está en la cronología.')
assert.ok(!norm.texts!.unknowns.some(u => u.es.startsWith('Desde cuándo')))
assert.ok(!JSON.stringify(norm.texts).includes('robó'))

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
