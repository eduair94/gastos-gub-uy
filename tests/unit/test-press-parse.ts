/** Los lectores de prensa contra feeds reales del 31-12-2026, recortados y sin el cuerpo de las notas. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { OUTLETS, outletById } from '../../shared/press/outlets'
import { canonicalUrl, parseFeed } from '../../shared/press/parse'
import { isExcluded, isPolitical } from '../../shared/press/political'

const NOW = new Date('2026-12-31T23:30:00Z')
const read = (file: string) => readFileSync(join(__dirname, '../fixtures/press', file), 'utf8')
const parse = (id: string, file: string) => parseFeed(read(file), outletById(id)!, NOW)

// --- La política publicada ----------------------------------------------------
assert.equal(new Set(OUTLETS.map(o => o.id)).size, OUTLETS.length)
assert.ok(!OUTLETS.some(o => /lr21|parlamento\.gub\.uy/.test(o.url)), 'LaRed21 y el Parlamento rechazan a nuestro agente')

// --- Un feed por formato --------------------------------------------------------
const pais = parse('el-pais', 'el-pais.xml')
assert.equal(pais.length, 3, 'El País anida un <item> publicitario dentro de cada <item>')
assert.equal(pais[1]!.section, 'Política')
assert.match(pais[1]!.title, /^Orsi, el MPP/)
assert.equal(pais[1]!.publishedAt.toISOString(), '2026-12-31T22:28:27.000Z')

const observador = parse('el-observador', 'el-observador.xml')
assert.equal(observador.length, 3)
assert.equal(observador[0]!.section, 'futbol', 'el mapa de noticias no trae sección: sale de la dirección')

const portal = parse('montevideo-portal', 'montevideo-portal.xml')
assert.equal(portal[0]!.url, 'https://www.montevideo.com.uy/auc.aspx?987354', 'el id de la nota es la consulta')
assert.equal(new Set(portal.map(n => n.url)).size, 3)

for (const [id, file] of [['la-diaria', 'la-diaria.xml'], ['brecha', 'brecha.xml'], ['el-telegrafo', 'el-telegrafo.xml']] as const) {
  const notes = parse(id, file)
  assert.equal(notes.length, 3, id)
  for (const n of notes) assert.deepEqual(Object.keys(n).sort(), ['publishedAt', 'section', 'title', 'url'], 'nunca el cuerpo')
}

const presidencia = parse('presidencia', 'presidencia.html')
assert.equal(presidencia.length, 3)
assert.match(presidencia[0]!.title, /^Sinae desplegó recursos/)
assert.equal(presidencia[0]!.publishedAt.toISOString().slice(0, 10), '2026-12-31')
assert.match(presidencia[0]!.url, /^https:\/\/www\.gub\.uy\/presidencia\/comunicacion\/noticias\/sinae/)

// --- Lo que un feed manda mal -----------------------------------------------------
const rss = (link: string, date: string) => `<rss><channel><item><title>Nota</title><link>${link}</link><pubDate>${date}</pubDate></item></channel></rss>`
const paisOutlet = outletById('el-pais')!
assert.deepEqual(parseFeed('<!DOCTYPE html><html><body>Solicitud bloqueada</body></html>', paisOutlet, NOW), [])
assert.deepEqual(parseFeed('', paisOutlet, NOW), [])
assert.deepEqual(parseFeed(rss('https://a.uy/1', 'Fri, 17 Nov 2017 16:04:35 -0300'), paisOutlet, NOW), [], 'una nota fijada de 2017 no es nueva')
assert.deepEqual(parseFeed(rss('https://a.uy/1', 'ayer'), paisOutlet, NOW), [])
assert.deepEqual(parseFeed(rss('javascript:alert(1)', 'Thu, 31 Dec 2026 10:00:00 GMT'), paisOutlet, NOW), [])
assert.equal(parseFeed(rss('https://a.uy/1', 'Sat, 02 Jan 2027 10:00:00 GMT'), paisOutlet, NOW)[0]!.publishedAt.getTime(), NOW.getTime(), 'una fecha futura no encabeza la lista')

assert.equal(canonicalUrl('http://a.uy/n?utm_source=x&id=7&fbclid=z#c'), 'https://a.uy/n?id=7')
assert.equal(canonicalUrl('https://a.uy/n?utm_medium=rss'), 'https://a.uy/n')
assert.equal(canonicalUrl('no es una dirección'), null)

// --- Qué es política ----------------------------------------------------------------
const h = (title: string, section: string | null = null) => ({ title, section })
assert.ok(isPolitical(h('Diputados aprobó por amplia mayoría el proyecto de ley de competitividad')))
assert.ok(isPolitical(h('Rige desde enero el ajuste', 'Política')))
assert.ok(isPolitical(h('Oposición pide interpelar al canciller')))
assert.ok(!isPolitical(h('El gobierno de Milei envió un proyecto de ley al Senado', 'mundo')), 'otro país')
assert.ok(!isPolitical(h('El clásico tuvo a un ministro en la tribuna', 'Fútbol uruguayo')))
assert.ok(isPolitical(h('Gobierno resolvió mantener los precios de los combustibles')))
assert.ok(!isPolitical(h('Gobierno de Trump amenaza a Cuba')))
assert.ok(!isPolitical(h('El pronóstico para el viernes 1 de enero')))

// --- Lo que nunca entra en un seguimiento ----------------------------------------------
assert.ok(isExcluded(h('Exministro fue imputado por la Fiscalía')))
assert.ok(isExcluded(h('Orsi, el MPP y el sector de la educación despidieron a Gabriela Dobal', 'Política')))
assert.ok(isExcluded(h('Senador fue internado tras una descompensación')))
assert.ok(isExcluded(h('Un hombre en el Borro', 'Policiales')))
assert.ok(!isExcluded(h('Diputados aprobó la ley de competitividad con cambios')))
assert.ok(!isExcluded(h('Presidencia prescinde de un asesor')), '«pres» no es «preso»')

console.log('✅ test-press-parse')
