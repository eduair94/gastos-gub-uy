/** La clave de la caché del cruce: un filtro, una clave. Si dos filtros la comparten, una ficha muestra las cifras de otra. */
import assert from 'node:assert/strict'
import { crossReferenceKey } from '../../app/server/utils/cross-reference'

const base = crossReferenceKey({ search: 'boleto', buyers: ['A', 'B'] }, { ledgerLimit: 30, withBuyers: true })

assert.equal(crossReferenceKey({ buyers: ['A', 'B'], search: 'boleto' }, { ledgerLimit: 30, withBuyers: true }), base, 'el orden de los campos no cambia la clave')
assert.equal(crossReferenceKey({ search: 'boleto', buyers: ['A', 'B'], yearFrom: undefined }, { ledgerLimit: 30, withBuyers: true }), base, 'un campo vacío no cambia la clave')

const others = [
  crossReferenceKey({ search: 'boletos', buyers: ['A', 'B'] }, { ledgerLimit: 30, withBuyers: true }),
  crossReferenceKey({ search: 'boleto', buyers: ['A,B'] }, { ledgerLimit: 30, withBuyers: true }),
  crossReferenceKey({ search: 'boleto', buyers: ['A', 'B'], yearFrom: 2020 }, { ledgerLimit: 30, withBuyers: true }),
  crossReferenceKey({ search: 'boleto', buyers: ['A', 'B'] }, { ledgerLimit: 40, withBuyers: true }),
  crossReferenceKey({ search: 'boleto', buyers: ['A', 'B'] }, { ledgerLimit: 30 }),
  crossReferenceKey({ search: 'boleto', buyers: ['A', 'B'] }, { ledgerLimit: 30, withBuyers: true, lines: { words: 'criolla', pattern: 'criolla' } }),
  crossReferenceKey({ search: 'boleto', buyers: ['A', 'B'] }, { ledgerLimit: 30, withBuyers: true, lines: { words: 'criolla', pattern: 'samba' } }),
]
assert.equal(new Set([base, ...others]).size, others.length + 1, 'otro filtro u otra forma tiene otra clave')

console.log('cross-reference-key.test OK')
process.exit(0)
