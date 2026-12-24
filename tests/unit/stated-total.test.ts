/**
 * El total que dice la resolución firmada. Textos reales del portal. Sin base ni red.
 * Run: npx tsx tests/unit/stated-total.test.ts
 */
import assert from 'node:assert/strict'
import { statedTotal } from '../../src/jobs/lib/stated-total'
import { needsCheck, needsPage } from '../../src/jobs/lib/lumpsum-candidates'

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

// La resolución se lee una sola vez, y sólo después de que la ficha coincidió.
const release = { id: 'x', tag: ['award'], amount: { primaryAmount: 2e8, totalAmounts: { UYU: 2e8 } } }
const agreed = { storedTotal: 2e8, storedCurrency: 'UYU', verified: true, checkedAt: new Date() }
assert.deepEqual([needsPage(release, agreed), needsCheck(release, agreed)], [false, true])
assert.equal(needsCheck(release, { ...agreed, resolutionRead: true }), false)
assert.equal(needsCheck(release, { ...agreed, verified: false }), false)
assert.equal(needsCheck(release, undefined), true)

console.log('stated-total: OK')
process.exit(0)
