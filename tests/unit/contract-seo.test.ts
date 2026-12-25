/**
 * La ficha de una compra no anuncia una adjudicación que no existe, y su `Dataset`
 * cumple los requisitos de Google.
 *
 * El 22-12-2026 las fichas de llamado publicaban «adjudicó $ 0 a  el …», y Search
 * Console contaba 3.010 datasets inválidos por una `description` corta o ausente.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { clipSentence, contractIsIncome, contractSeoKind, isAdjustment, noMoneyKey } from '../../app/utils/contract'
import { DATASET_DESCRIPTION_MAX, DATASET_DESCRIPTION_MIN, datasetDescription, datasetLd } from '../../app/utils/dataset-ld'

const APP = join(__dirname, '../../app')
const awards = [{ suppliers: [{ id: 'R213300470015', name: 'FEDIR S A' }] }]

// Un ajuste de $ 378 mostraba «Total con impuestos $ 5.011.829», que es el de la compra entera.
assert.equal(isAdjustment({ tag: ['awardUpdate'] }), true)
assert.equal(isAdjustment({ tag: ['award', 'awardUpdate'] }), false)
const contractPage = readFileSync(join(APP, 'pages/contracts/[id].vue'), 'utf8')
assert.match(contractPage, /const total = isAdjustment\(contract\.value\) \? null : featRes/)
assert.match(contractPage, /if \(isAdjustment\(contract\.value\) \|\| row\.nro === null/)
// Una adjudicación anulada no espera ningún importe.
assert.equal(noMoneyKey({ tag: ['awardCancellation'] }), 'contract.noMoneyAnnulled')
assert.equal(noMoneyKey({ tag: ['tender'] }), 'contract.noMoneyStage')

// Cero es «sin monto». Las fichas del Tribunal decían «$ 0 Adjudicado» de compras que sólo tienen el llamado.
assert.match(readFileSync(join(APP, 'pages/investigaciones/casos/[slug].vue'), 'utf8'), /:amount="kpis\.total \|\| null"/)
assert.match(readFileSync(join(APP, 'components/ContractLedger.vue'), 'utf8'), /:amount="c\.amount \|\| null"/)

// Sólo una adjudicación con monto y proveedor cita plata.
assert.equal(contractSeoKind({ tag: ['award'], awards, amount: { primaryAmount: 7715 } }), 'award')
assert.equal(contractSeoKind({ tag: ['awardUpdate'], awards, amount: { primaryAmount: 7715 } }), 'stage', 'un ajuste corrige una línea: «adjudicó $ 378» era falso')
assert.equal(contractSeoKind({ tag: ['award'], awards, amount: { primaryAmount: 0 } }), 'awardNoAmount')
assert.equal(contractSeoKind({ tag: ['award'], awards }), 'awardNoAmount')
assert.equal(contractSeoKind({ tag: ['award'], awards, amount: { primaryAmount: 392_369_350_000 } }), 'awardNoAmount', 'un monto imposible no va al buscador')
assert.equal(contractSeoKind({ tag: ['award'], awards: [{ suppliers: [] }], amount: { primaryAmount: 10 } }), 'stage')
for (const tag of ['tender', 'tenderUpdate', 'tenderAmendment', 'tenderCancellation', 'awardCancellation']) {
  assert.equal(contractSeoKind({ tag: [tag], awards, amount: { primaryAmount: 10 } }), 'stage', `${tag} no adjudica`)
}
assert.equal(contractSeoKind(null), 'stage')

// Una concesión llega con el monto en negativo: la ficha publicaba «Adjudicado $ -26.399.504.206».
assert.equal(contractIsIncome({ amount: { primaryAmount: -26_399_504_205.9 } }), true)
assert.equal(contractIsIncome({ amount: { primaryAmount: 0 } }), false)
assert.equal(contractIsIncome({ amount: { primaryAmount: 7715 } }), false)
assert.equal(contractIsIncome({}), false)
assert.equal(contractIsIncome(null), false)
{
  const src = readFileSync(join(APP, 'pages/contracts/[id].vue'), 'utf8')
  assert.match(src, /isIncome \? t\('contract\.incomeAmount'\)/, 'la ficha nombra el ingreso')
  assert.match(src, /!\(total\.amount > 0\)/, 'un total oficial de $ 0 no se publica al lado de «Sin monto»')
  // 1.881 registros no traen organismo: el título quedaba «Objeto —  — Con la tuya».
  assert.doesNotMatch(src, /buyer\?\.name \?\? ''/, 'ningún texto para buscadores deja el organismo vacío')
}

// El objeto cierra como frase.
assert.equal(clipSentence('  Pintura   de aulas ', 90), 'Pintura de aulas.')
assert.equal(clipSentence('Pintura de aulas.', 90), 'Pintura de aulas.')
assert.equal(clipSentence('uno dos tres cuatro', 12), 'uno dos…')
assert.equal(clipSentence('x'.repeat(50), 10), `${'x'.repeat(10)}…`)
assert.equal(clipSentence('ya cortado…', 90), 'ya cortado…')
assert.equal(clipSentence('', 90), '')

// La descripción de una ficha con un título corto («pintura») llega al mínimo de Google.
for (const locale of ['es', 'en']) {
  const { contractDetail } = JSON.parse(readFileSync(join(APP, `i18n/locales/${locale}.json`), 'utf8')).seo
  for (const key of ['description', 'descriptionNoAmount', 'descriptionStage']) {
    const fixed = contractDetail[key].replace(/\{\w+\}/g, '')
    assert.ok(datasetDescription('pintura', fixed).length >= DATASET_DESCRIPTION_MIN, `${locale}.${key} es corta`)
  }
  assert.ok(!contractDetail.descriptionStage.includes('{amount}'), `${locale}: una etapa sin plata no cita un monto`)
}

assert.equal(datasetDescription('Lectores de Cedula', undefined, '  '), 'Lectores de Cedula.')
assert.equal(datasetDescription('pintura', 'Llamado: pintura de aulas.'), 'pintura. Llamado: pintura de aulas.')
assert.equal(datasetDescription('Llamado: pintura.', 'pintura'), 'Llamado: pintura.', 'no repite un texto ya incluido')
assert.equal(datasetDescription('a'.repeat(6000)).length, DATASET_DESCRIPTION_MAX)

const ld = datasetLd({ name: 'x', description: 'y', creator: { '@type': 'Organization', 'name': 'ASSE' }, url: undefined, identifier: 'ocds-1' })
assert.equal(ld['@type'], 'Dataset')
assert.ok(ld.license.startsWith('https://'))
assert.ok(!('url' in ld), 'un campo sin valor no se publica')

// Ninguna ficha vuelve a armar a mano un Dataset sin descripción, licencia o creador válido.
for (const page of ['contracts/[id].vue', 'products/[code].vue', 'buyers/[id].vue', 'gastos/[year].vue']) {
  const src = readFileSync(join(APP, 'pages', page), 'utf8')
  assert.ok(src.includes('datasetLd('), `${page} usa datasetLd`)
  assert.ok(!src.includes('\'@type\': \'Dataset\''), `${page} arma un Dataset a mano`)
}

console.log('contract-seo: ok')
