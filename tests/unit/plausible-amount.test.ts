/**
 * La ficha de un contrato marca un monto imposible, con el mismo techo que los totales.
 *
 * Caso real (consulta de un lector, 20-12-2026): adjudicacion-1154329, UTE,
 * Licitación Abreviada 102132/2024, 850.000 unidades de alambrado a $ 461.611.
 * El total de $ 392.369.350.000 ya no entraba en los totales del sitio, pero la
 * ficha lo mostraba sin aviso, y además lo pasaba a pesos de hoy.
 *
 * Corré: npx tsx tests/unit/plausible-amount.test.ts
 */
import assert from 'node:assert/strict'
import { MAX_PLAUSIBLE_RELEASE_UYU, isImplausibleReleaseAmount, isLongTermTotal } from '../../shared/utils/plausible-amount'
import { contractHasImplausibleAmount } from '../../app/utils/contract'

// El techo es el mismo que usa src/jobs/analytics-pipeline.ts por defecto.
assert.equal(MAX_PLAUSIBLE_RELEASE_UYU, 50_000_000_000)

// El borde: los totales excluyen con `$lt` el techo, así que el techo mismo ya es imposible.
assert.equal(isImplausibleReleaseAmount(50_000_000_000), true, 'el techo mismo')
assert.equal(isImplausibleReleaseAmount(49_999_999_999), false, 'debajo del techo')
assert.equal(isImplausibleReleaseAmount(null), false, 'sin monto')
assert.equal(isImplausibleReleaseAmount(Number.NaN), false, 'NaN')
assert.equal(isImplausibleReleaseAmount(Number.POSITIVE_INFINITY), false, 'infinito no es un monto')

// La ficha real.
const fence = { amount: { primaryAmount: 392_369_350_000, primaryCurrency: 'UYU' } }
assert.equal(contractHasImplausibleAmount(fence), true, 'adjudicacion-1154329')

// Un contrato grande pero posible no lleva la marca.
assert.equal(contractHasImplausibleAmount({ amount: { primaryAmount: 18_958_000_000 } }), false, 'obra vial de 19 mil millones')

// Un total ya corregido contra la ficha oficial lleva su propia marca, no ésta.
const corrected = {
  amount: {
    primaryAmount: 60_000_000_000,
    verifiedOverride: { sourceUrl: 'https://www.comprasestatales.gub.uy/x', officialTotal: 1 },
  },
}
assert.equal(contractHasImplausibleAmount(corrected), false, 'verifiedOverride manda')

// El Ferrocarril Central supera el techo y es real: 18 años de pagos.
assert.equal(isLongTermTotal('adjudicacion-621230'), true)
assert.equal(isLongTermTotal('adjudicacion-1154329'), false)
assert.equal(isLongTermTotal(undefined), false)

// Sin contrato, sin marca.
assert.equal(contractHasImplausibleAmount(null), false, 'null')

console.log('plausible-amount: ok')
