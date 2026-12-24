/**
 * Las cifras que una tarjeta escribe a mano y otro archivo desmiente.
 *
 * El hub decía «4 hallazgos» con 32 publicados. TV Ciudad mostraba en pesos tres compras en dólares.
 */
import assert from 'node:assert/strict'

import { INV_CONTENT } from '../../app/data/investigaciones'
import { FINDINGS } from '../../app/data/investigaciones-hallazgos'
import { TVC_LEDGER } from '../../app/data/investigaciones-tvciudad'

assert.ok(INV_CONTENT.es.hub.cardHallazgos.tags.includes(`${FINDINGS.length} hallazgos`), 'la tarjeta dice otra cantidad de hallazgos')
assert.ok(INV_CONTENT.en.hub.cardHallazgos.tags.includes(`${FINDINGS.length} findings`), 'the card states another number of findings')

const inDollars = TVC_LEDGER.filter(r => r.currency === 'USD').map(r => r.recordId).sort()
assert.deepEqual(inDollars, ['adjudicacion-i341563', 'adjudicacion-i480983', 'adjudicacion-i482424'])

console.log('PASS investigaciones-cifras')
