/**
 * Las compras integradas salen del portal con la forma del archivo anual.
 *
 * Las fichas son de 2025. Los valores esperados son los del archivo oficial de ARCE para la misma
 * compra. Las 23 adjudicaciones comparadas al escribirlo coincidieron en total, proveedor y fecha.
 * Run: npx tsx tests/unit/portal-release.test.ts
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { isIntegratedCompra, losesPurchasesInFeed, portalCoveredFrom } from '../../shared/integrated-buyers'
import { sourceInstant } from '../../shared/utils/deadline'
import { itemPageUrls } from '../../shared/utils/item-pages'
import type { IPortalDay } from '../../shared/models/portal_day'
import { isIntegratedBacklog } from '../../src/jobs/open-calls/sync'
import { isDayDone, whyDayStaysOpen } from '../../src/jobs/portal/day-rules'
import { awardsListing, lastDays, parseListing } from '../../src/jobs/portal/listing'
import { parsePortalAward, parsePortalCall, portalDate, portalPrices, UnreadablePageError } from '../../src/jobs/portal/parse-release'
import { MAX_UNANSWERED_IN_A_ROW, PortalReader } from '../../src/jobs/portal/reader'
import { PortalSync, syncAwards, type PortalDayStore } from '../../src/jobs/sync-portal-releases'
import { reiteracionUrl } from '../../src/jobs/releases/reiteracion-probe'
import { applyOfficialCurrencies } from '../../src/jobs/verify-currencies'
import { portalCurrency } from '../../shared/utils/portal-currency'
import { calculateTotalAmounts, convertToUYU } from '../../src/utils/amount-calculator'

const page = (name: string) => readFileSync(path.join(__dirname, '../fixtures/portal', name), 'utf8')

// Lista
const listed = parseListing(page('listing-adj.xml'))
assert.deepEqual(listed.map(e => e.compraId), ['i509610', 'i509609', '1365919'])
assert.deepEqual(listed.map(e => isIntegratedCompra(e.compraId)), [true, true, false])
assert.equal(listed[2]!.publishedAt.toISOString(), '2026-12-23T00:20:15.000Z')
assert.throws(() => parseListing('<html><body>Error 503</body></html>'), /did not return a listing/,
  'un portal caído no es un día sin compras')
assert.match(awardsListing('2026-12-22'), /rango-fecha\/2026-12-22%2000%3A00%3A00_2026-12-22%2023%3A59%3A59$/)
assert.deepEqual(lastDays(2, new Date('2026-12-25T02:00:00Z')), ['2026-12-24', '2026-12-23'], 'el día es el de Montevideo')
assert.equal(sourceInstant('2026-12-22T23:59:59Z').toISOString(), '2026-12-23T02:59:59.000Z')

// Cobertura: el aviso no puede decir «desde» un día que tiene un hueco después
assert.equal(portalCoveredFrom([]), null)
assert.equal(portalCoveredFrom(['2026-12-23', '2026-12-20', '2026-12-22']), '2026-12-22')
assert.equal(portalCoveredFrom(['2026-03-01', '2026-02-28']), '2026-02-28')
assert.deepEqual(['98-1', '61-1', '10-3'].map(losesPurchasesInFeed), [true, false, false])

// Moneda y fecha
assert.deepEqual(['$ 1,00', 'U$S 1,00', 'U$S B 1,00', 'U$S P 1,00', 'EUR 1,00', 'UR 0,34'].map(portalCurrency),
  ['UYU', 'USD', 'USD', 'USD', 'EUR', 'UYR'])
assert.deepEqual(['U$SF 4.457.270,00', 'U$SP 1,00', 'GUAR 9.900.000,00', 'PAR 1.275.000,00', 'DNEO 1,00', '$COL 5,00'].map(portalCurrency),
  ['USD', 'USD', 'PYG', 'ARS', 'NZD', 'COP'])
assert.equal(portalCurrency('UAR 1,00'), null, 'una sigla sin cotización no se lee como pesos')
assert.equal(portalDate('16/02/2027 14:15hs'), '2027-02-16T14:15:00Z')
assert.equal(portalDate('sin fecha'), null)

// Montevideo, pesos
const mdeo = parsePortalAward([page('adjudicacion-i483492.html')], 'i483492')!
assert.equal(mdeo.id, 'adjudicacion-i483492')
assert.equal(mdeo.ocid, 'ocds-yfs5dr-i483492')
assert.deepEqual([mdeo.buyer.id, mdeo.buyer.name], ['98-1', 'Intendencia de Montevideo'])
assert.ok(mdeo.awards.some(a => a.id === 'R/211620170016'))

// OSE, dólares y reiteración
const ose = parsePortalAward([page('adjudicacion-i470706.html')], 'i470706')!
assert.deepEqual(Object.keys(calculateTotalAmounts(ose.awards).totalAmounts), ['USD'])
const types = (ose.awards[0]!.documents as Array<{ documentType: string, url: string }>)
assert.ok(types.some(d => d.documentType === 'reiteracionGasto' && d.url.endsWith('/reiteracion_i470706.doc')))
assert.equal(reiteracionUrl('i470706', 'doc'), 'https://www.comprasestatales.gub.uy/Resoluciones/reiteracion_i470706.doc')
assert.equal(reiteracionUrl('1331990', 'doc'), 'https://www.comprasestatales.gub.uy/Resoluciones/reiter_1331990.doc')

// ANP, Unidad Reajustable: el archivo oficial la publica como Unidad Indexada
const anp = parsePortalAward([page('adjudicacion-i459026.html')], 'i459026')!
assert.equal(Math.round(calculateTotalAmounts(anp.awards).totalAmounts.UYR!), 36_720)
assert.ok(convertToUYU(36_720, 'UYR', null, null) > 60_000_000, '36.720 UR son unos 70 millones de pesos')

const inFeed = (amount: number, currency = 'UYI') => [{ items: [{ unit: { value: { amount, currency } } }] }] as never
const anpPrices = portalPrices([page('adjudicacion-i459026.html')])
assert.deepEqual(applyOfficialCurrencies(inFeed(0.34), anpPrices), [{ from: 'UYI', to: 'UYR', lines: ['0.0'] }])
assert.deepEqual(applyOfficialCurrencies(inFeed(0.35), anpPrices), [], 'otro precio no se toca')
assert.deepEqual(applyOfficialCurrencies(inFeed(0.34, 'UYU'), anpPrices), [], 'los pesos del feed no se discuten')
assert.deepEqual(applyOfficialCurrencies(inFeed(5), [{ amount: 5, currency: 'UYR' }, { amount: 5, currency: 'UYU' }]), [], 'ambiguo')
assert.deepEqual(applyOfficialCurrencies(inFeed(5, 'USD'), [{ amount: 5, currency: 'USD' }]), [], 'la ficha confirma el dólar')

// Un stand en guaraníes que el cargador completó como dólares (432064), y una traducción en UAR (1201780)
const stand = inFeed(4_950_000, 'USD')
assert.deepEqual(applyOfficialCurrencies(stand, [{ amount: 4_950_000, currency: 'PYG' }]), [{ from: 'USD', to: 'PYG', lines: ['0.0'] }])
assert.deepEqual(applyOfficialCurrencies(stand, [{ amount: 4_950_000, currency: 'PYG' }]), [], 'es idempotente')
assert.deepEqual(applyOfficialCurrencies(inFeed(1, 'USD'), [{ amount: 1, currency: null }]), [{ from: 'USD', to: null, lines: ['0.0'] }])

// Una ficha que cambió de forma corta. No produce un total menor.
const broken = page('adjudicacion-i470706.html').replace('Precio unitario sin impuestos', 'Precio')
assert.throws(() => parsePortalAward([broken], 'i470706'), UnreadablePageError)
assert.throws(() => parsePortalAward(['<html></html>'], 'i1'), UnreadablePageError)
assert.throws(() => parsePortalCall('<html></html>', 'i1'), UnreadablePageError)
const deserted = page('adjudicacion-i470706.html').replace(/Adjudicada\s+totalmente/i, 'Desierta')
assert.notEqual(deserted, page('adjudicacion-i470706.html'))
assert.equal(parsePortalAward([deserted], 'i470706'), null, 'una compra desierta no tiene adjudicación')

// Llamado
const call = parsePortalCall(page('llamado.html'), 'i461937')
assert.deepEqual(call.tag, ['tender'])
assert.equal(call.buyer.id, '64-1')
assert.equal((call.tender as { tenderPeriod: { endDate: string } }).tenderPeriod.endDate, '2025-05-08T11:00:00Z')

// Una ficha larga reparte los renglones en páginas de 100. Sin las siguientes, el total sale menor.
const pager = '<div id="pagination">1 <a href="/consultas/items/page/2/id/i470706">2</a> <a href="/consultas/items/page/3/id/i470706">3</a> <a href="/consultas/items/page/2/id/i470706">next</a>'
const long = page('adjudicacion-i470706.html').replace('<div id="pagination">', pager)
assert.deepEqual(itemPageUrls(long), [2, 3].map(n => `https://www.comprasestatales.gub.uy/consultas/detalle/page/${n}/id/i470706`),
  'el link de la ficha sólo sirve con la cookie de sesión')
assert.deepEqual(itemPageUrls(page('adjudicacion-i470706.html')), [])
assert.throws(() => parsePortalAward([long], 'i470706'), /missing item pages/)
const single = ose.awards.flatMap(a => a.items as unknown[]).length
assert.throws(() => parsePortalAward([long, long, long], 'i470706'), /repeated item page/, 'la misma página dos veces duplica el total')
const third = long.replace('desc-item', 'desc-item third')
const second = long.replace('desc-item', 'desc-item second')
const joined = parsePortalAward([long, second, third], 'i470706')!
assert.equal(joined.awards.flatMap(a => a.items as unknown[]).length, single * 3)
const inflated = page('adjudicacion-i470706.html').replace(/(Monto Total de la Compra:?[^$]*\$S\s*(?:<[^>]+>\s*)*)([\d.]+)/, '$19$2')
assert.notEqual(inflated, page('adjudicacion-i470706.html'))
assert.throws(() => parsePortalAward([inflated], 'i470706'), /lines add up to/, 'los renglones no llegan al total oficial')

// Cuándo se cierra un día
const now = new Date('2026-12-24T23:00:00Z')
const day = (over = {}) => ({ day: '2026-12-22', listed: 500, integrated: 166, rejected: 0, unreachable: 0, attempts: 1, ...over })
assert.equal(whyDayStaysOpen(day()), null)
assert.equal(whyDayStaysOpen(day({ rejected: 16 })), null)
assert.match(whyDayStaysOpen(day({ rejected: 17, attempts: 9 }))!, /17 of 166 pages unreadable/)
assert.equal(whyDayStaysOpen(day({ integrated: 3, rejected: 1 })), null, 'una ficha rota no traba un día chico')
assert.match(whyDayStaysOpen(day({ unreachable: 1, attempts: 2 }))!, /unanswered/)
assert.equal(whyDayStaysOpen(day({ unreachable: 1, attempts: 3 })), null, 'una ficha que nunca contesta no traba el día para siempre')
assert.match(whyDayStaysOpen(day({ listed: 0, integrated: 0 }))!, /empty listing/)
assert.match(whyDayStaysOpen(day({ day: '2026-05-01', listed: 0, integrated: 0 }))!, /empty listing/, 'un día viejo también espera')
assert.equal(whyDayStaysOpen(day({ day: '2026-12-20', listed: 0, integrated: 0 })), null, 'domingo')
assert.equal(isDayDone({ open: true, rejected: [], syncedAt: now }, now), false)
assert.equal(isDayDone({ rejected: [], syncedAt: new Date(0) }, now), true)
assert.equal(isDayDone({ rejected: ['i1'], syncedAt: new Date('2026-12-20T00:00:00Z') }, now), true)
assert.equal(isDayDone({ rejected: ['i1'], syncedAt: new Date('2026-12-10T00:00:00Z') }, now), false)

// El atraso entra sin alertas. Un llamado que el feed publica tarde sigue avisando.
const old = new Date('2026-12-01T00:00:00Z')
assert.equal(isIntegratedBacklog({ compraId: 'i5', publishDate: old }, now), true)
assert.equal(isIntegratedBacklog({ compraId: 'i5', publishDate: new Date('2026-12-23T00:00:00Z') }, now), false)
assert.equal(isIntegratedBacklog({ compraId: '1365919', publishDate: old }, now), false)

// Un día vacío no se cierra solo. El portal no publicó nada del 23 al 29-10-2026: eso es un hueco, y
// los días anteriores se cargan en la misma noche. Un portal que dejó de listar corta la corrida.
async function emptyDays() {
  const compra = [{ compraId: 'i1', title: '', link: '', publishedAt: new Date() }]
  const night = async (at: string, lists: (day: string) => boolean, saved = new Map<string, IPortalDay>()) => {
    const sync = new PortalSync(true)
    sync.listing = async url => lists(/rango-fecha\/([\d-]{10})/.exec(url)![1]!) ? compra : []
    sync.pending = async () => []
    const store: PortalDayStore = { all: async () => [...saved.values()], save: async (d) => { saved.set(d._id, d) } }
    const info = console.log
    console.log = () => {}
    const error = await syncAwards(sync, 2500, store, new Date(`${at}T23:00:00Z`)).then(() => null, (e: Error) => e.message)
    console.log = info
    return { error, saved, closed: (day: string) => Boolean(saved.get(day) && !saved.get(day)!.open) }
  }
  const gap = (day: string) => day < '2026-10-23' || day > '2026-10-29'

  // El hueco real: la primera noche llega hasta enero. Los días hábiles vacíos esperan tres noches.
  let run = await night('2026-12-25', gap)
  assert.equal(run.error, null)
  assert.ok(run.closed('2026-10-22') && run.closed('2026-01-02') && run.closed('2026-10-24'))
  assert.equal(run.closed('2026-10-27'), false)
  await night('2026-12-26', gap, run.saved)
  run = await night('2026-12-27', gap, run.saved)
  assert.ok(run.closed('2026-10-27'), 'a la tercera noche el hueco queda cerrado')

  // El portal sólo lista lo nuevo: corta, avisa cada noche y no cierra ningún día vacío, sábados incluidos.
  const onlyRecent = (day: string) => day > '2026-10-29'
  run = await night('2026-12-25', onlyRecent)
  for (const at of ['2026-12-26', '2026-12-27', '2026-12-28']) {
    run = await night(at, onlyRecent, run.saved)
    assert.match(run.error!, /days in a row came back empty/)
  }
  assert.equal([...run.saved.values()].some(d => !d.listed && !d.open), false)

  // Con todo al día el portal deja de listar: el domingo no se cierra. Se cierra cuando el lunes trae compras.
  const upToDate = () => new Map([...run.saved.values()].filter(d => d.listed).map(d => [d._id, d] as const))
  const known = upToDate()
  for (const d of lastDays(400, new Date('2026-12-28T23:00:00Z'))) known.set(d, { _id: d, listed: 9, integrated: 1, attempts: 1, rejected: [], syncedAt: new Date() })
  known.delete('2026-12-27')
  run = await night('2026-12-28', () => false, new Map(known))
  assert.match(run.error!, /came back empty/)
  assert.equal(run.closed('2026-12-27'), false)
  run = await night('2026-12-28', day => day <= '2026-12-25', new Map(known))
  assert.equal(run.error, null)
  assert.equal(run.closed('2026-12-27'), false)
  run = await night('2026-12-29', day => day !== '2026-12-27', run.saved)
  assert.equal(run.error, null)
  assert.ok(run.closed('2026-12-27'))

  // Un feriado por semana: 40 días vacíos sueltos quedan abiertos a la vez y no son un portal roto.
  const holidays = (day: string) => new Date(day).getUTCDay() !== 3 || day > '2026-12-10'
  run = await night('2026-12-25', holidays)
  assert.equal(run.error, null)
  assert.ok([...run.saved.values()].filter(d => d.open).length > 40)
  await night('2026-12-26', holidays, run.saved)
  run = await night('2026-12-27', holidays, run.saved)
  assert.equal(run.error, null)
  assert.equal([...run.saved.values()].some(d => d.open), false)

  // El portal deja de listar lo nuevo un jueves: avisa al tercer día hábil y no cierra ningún día, ni el fin de semana.
  const stopped = (day: string) => day < '2026-12-03'
  const errors: (string | null)[] = []
  run = await night('2026-12-03', stopped)
  for (const at of ['2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10']) {
    run = await night(at, stopped, run.saved)
    errors.push(run.error)
  }
  assert.deepEqual(errors.slice(0, 4), [null, null, null, null])
  for (const e of errors.slice(4)) assert.match(e!, /lists nothing since 2026-12-03/)
  assert.equal([...run.saved.values()].some(d => d._id >= '2026-12-03' && !d.open), false)
  // Cuando vuelve a listar, los días que sí tenían compras se cargan.
  run = await night('2026-12-11', () => true, run.saved)
  assert.equal(run.error, null)
  assert.equal(run.saved.get('2026-12-04')!.listed, 1)
  assert.equal([...run.saved.values()].some(d => d.open), false)
}

async function reader() {
  // Un portal que no contesta corta la corrida. Un 404 sí es una respuesta.
  let asked = 0
  const mute = new PortalReader(async () => { asked++; return { body: null, notFound: false } }, 0)
  await assert.rejects(async () => { for (;;) await mute.award('i1') }, /did not answer/)
  assert.equal(asked, MAX_UNANSWERED_IN_A_ROW)
  const missing = new PortalReader(async () => ({ body: null, notFound: true }), 0)
  for (let i = 0; i < 20; i++) assert.deepEqual(await missing.award('i1'), { pages: null, notFound: true })

  // Pide todas las páginas. Si falta una, la ficha entera queda sin leer.
  const urls: string[] = []
  const paged = new PortalReader(async (url) => { urls.push(url); return { body: Buffer.from(long), notFound: false } }, 0)
  assert.equal((await paged.award('i470706')).pages!.length, 3)
  assert.deepEqual(urls.slice(1), itemPageUrls(long))
  const cut = new PortalReader(async url => ({ body: /page\/3/.test(url) ? null : Buffer.from(long), notFound: false }), 0)
  assert.deepEqual(await cut.award('i470706'), { pages: null, notFound: false })

  // Cinco fichas ilegibles seguidas cortan el día. Si ya se sabía que lo eran, no: un día que se
  // repasa trae sólo esas, y trababa la carga de todos los anteriores.
  const garbage = new PortalReader(async () => ({ body: Buffer.from('<html></html>'), notFound: false }), 0)
  const entries = ['i1', 'i2', 'i3', 'i4', 'i5', 'i6'].map(compraId => ({ compraId, title: '', link: '', publishedAt: now }))
  const ids = entries.map(e => e.compraId)
  const fresh = await new PortalSync(true, garbage).store(entries, 'adjudicacion')
  assert.deepEqual(fresh, { rejected: ids.slice(0, 5), unanswered: [], stopped: true, down: null })
  const reopened = await new PortalSync(true, garbage).store(entries, 'adjudicacion', new Set(ids))
  assert.deepEqual(reopened, { rejected: ids, unanswered: [], stopped: false, down: null })
  // Un llamado ilegible no frena a los que siguen en la lista.
  const calls = await new PortalSync(true, garbage).store(entries, 'llamado')
  assert.deepEqual(calls, { rejected: ids, unanswered: [], stopped: false, down: null })

  // El portal se cae a mitad de un día: lo leído se guarda y el resto queda anotado.
  const written: string[] = []
  let served = 0
  const dying = new PortalReader(async () => served++ ? { body: null, notFound: false } : { body: Buffer.from(page('adjudicacion-i483492.html')), notFound: false }, 0)
  const sync = new PortalSync(true, dying)
  const info = console.log
  console.log = (line: string) => { written.push(line) }
  const cutShort = await sync.store([{ compraId: 'i483492', title: '', link: '', publishedAt: now }, ...entries], 'adjudicacion')
  console.log = info
  assert.match(written.join('\n'), /would store adjudicacion-i483492/)
  assert.ok(cutShort.down)
  assert.deepEqual([cutShort.unanswered, cutShort.rejected, cutShort.stopped], [ids, [], false])
}

emptyDays().then(reader).then(() => {
  console.log('portal-release: OK')
  process.exit(0)
}).catch((error) => {
  console.error(error)
  process.exit(1)
})
