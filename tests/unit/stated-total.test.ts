/**
 * El total que dice la resolución firmada. Textos reales del portal. Sin base ni red.
 * Run: npx tsx tests/unit/stated-total.test.ts
 */
import assert from 'node:assert/strict'
import { statedTotal } from '../../src/jobs/lib/stated-total'
import { needsCheck, needsPage, type OfficialTotalCheck } from '../../src/jobs/lib/lumpsum-candidates'
import { loadChecks, readStatedTotal } from '../../src/jobs/lib/stated-resolution'
import { OfficialTotalCheckModel } from '../../shared/models'

const uyu = (amount: number) => ({ currency: 'UYU', amount })

// Compra 1154329: el portal publica $ 392.369 millones.
assert.deepEqual(statedTotal('Total suma de rubros .............................$ 461.611,00 20% Imprevistos de obra ..........................$ 92.322,20 TOTAL ADJUDICADO ..........................$ 820.652,52'), uyu(820652.52))
// Reiteración de la 1041719. El número de la resolución y la fecha no son importes.
assert.deepEqual(statedTotal('Resolución N° 524/23, adjudicación a la firma Arnaldo C. Castro S.A. de la Licitación Abreviada Y101282, por el monto de $ 13.909.083.- (impuestos incluidos); 17.08.2023'), uyu(13909083))
// Los dos puntos separan millones en las resoluciones de UTE.
assert.deepEqual(statedTotal('TOTAL DE LA NEGOCIACIÓN................... $ 298:991.429,98'), uyu(298991429.98))
assert.deepEqual(statedTotal('ITEM 1: $ 343,50 Subtotal del servicio (24 meses)........ $ 3.043.442,00 TOTAL incluido Previsiones e IVA........ $ 3.712.999,24'), uyu(3712999.24))
assert.deepEqual(statedTotal('TOTAL C/IVA .................................USD 359.046,00'), { currency: 'USD', amount: 359046 })

// El mayor importe no tiene rótulo: el documento no declara el total.
assert.equal(statedTotal('Precio por tonelada: U$S 890,00. Cantidad 56.000 toneladas. Monto de la garantía: $ 18.195,00'), null)
assert.equal(statedTotal('TOTAL C/IVA USD 359.046,00 TIPO CAMBIO TOTAL (PESOS) 359.046,00 USD 38,739 13.909.083.-'), null)
// Un escaneo mal leído no da un importe a medias.
assert.equal(statedTotal('por un monto de $ 4.323 .951'), null)
assert.equal(statedTotal('por un monto de $ 820.652.52'), null)
assert.equal(statedTotal(''), null)
// Un precio por hora, por mes o por unidad no es el total. Una garantía tampoco.
assert.equal(statedTotal('se adjudica por un importe por hora de $ 1.399,00 más IVA, total 139900000 pesos'), null)
assert.equal(statedTotal('Monto unitario $ 45.600,00. Cantidad: 25.000 unidades'), null)
assert.equal(statedTotal('Precio total mensual $ 2.500.000,00 por 60 meses'), null)
assert.equal(statedTotal('por un monto de $ 2.500.000,00 por mes'), null)
assert.equal(statedTotal('monto de $ 7.000.000,00 por concepto de garantía. El gasto asciende a $ 140000000'), null)
assert.equal(statedTotal('Total $ 820.652,00. Equivale a $ 1,234,567.00'), null)
// Un RUT y un teléfono no son importes.
assert.deepEqual(statedTotal('RUT 211859020019, tel. 29001234, monto total de $ 144.173,00'), uyu(144173))

const URL_REITERATION = 'https://portal/reit.pdf', URL_ACT = 'https://portal/acta.pdf'
const document = (documentType: string, url: string) => ({ documentType, url })
const release = {
  id: 'x', tag: ['award'], amount: { primaryAmount: 2e8, totalAmounts: { UYU: 2e8 } },
  awards: [{
    suppliers: [{ id: 'R1' }], items: [{ unit: { value: { amount: 355 } } }],
    documents: [document('awardNotice', URL_ACT), document('reiteracionGasto', URL_REITERATION)],
  }],
}
const agreed: OfficialTotalCheck = { storedTotal: 2e8, storedCurrency: 'UYU', verified: true, checkedAt: new Date() }
const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000)

// Cada resolución se lee una sola vez, y sólo después de que la ficha coincidió.
assert.deepEqual([needsPage(release, agreed), needsCheck(release, agreed)], [false, true])
assert.equal(needsCheck(release, { ...agreed, resolutionsRead: 2 }), false)
assert.equal(needsCheck(release, { ...agreed, resolutionsRead: 1 }), true, 'se publicó otra después')
assert.equal(needsCheck(release, { ...agreed, verified: false }), false)
assert.equal(needsCheck(release, undefined), true)
assert.equal(needsCheck({ ...release, awards: [] }, agreed), false, 'sin resolución no queda nada por leer')
// La que el portal no entregó espera un día. Sin espera, cinco así cortan todas las corridas.
assert.equal(needsCheck(release, { ...agreed, resolutionFailedAt: ago(2) }), false)
assert.equal(needsCheck(release, { ...agreed, resolutionFailedAt: ago(25) }), true)

async function reading() {
  // Lo que el job recuerda llega entero a `needsCheck`: con una proyección releía siempre lo mismo.
  const stored = { _id: 'x', ...agreed, resolutionsRead: 2 }
  const original = OfficialTotalCheckModel.find
  OfficialTotalCheckModel.find = ((_filter: unknown, projection?: Record<string, unknown>) => ({
    lean: async () => [projection ? Object.fromEntries(Object.entries(stored).filter(([key]) => key === '_id' || key in projection)) : stored],
  })) as unknown as typeof original
  assert.equal(needsCheck(release, (await loadChecks()).get('x')), false)
  OfficialTotalCheckModel.find = original

  const asked: string[] = []
  const portal = (files: Record<string, Buffer | 'missing' | 'mute'>) => async (url: string) => {
    asked.push(url)
    const file = files[url]!
    return typeof file === 'string' ? { body: null, notFound: file === 'missing' } : { body: file, notFound: false }
  }
  const read = (files: Record<string, Buffer | 'missing' | 'mute'>) => readStatedTotal(release, portal(files), async () => {})
  // «No se pudo leer» no es «no declara el total».
  await assert.rejects(read({ [URL_REITERATION]: 'mute', [URL_ACT]: 'missing' }), /did not deliver https:\/\/portal\/reit\.pdf/)
  assert.deepEqual(asked, [URL_REITERATION, URL_ACT], 'primero la reiteración')
  assert.equal(await read({ [URL_REITERATION]: 'missing', [URL_ACT]: 'missing' }), null)
}

reading().then(() => {
  console.log('stated-total: OK')
  process.exit(0)
}).catch((error) => {
  console.error(error)
  process.exit(1)
})
