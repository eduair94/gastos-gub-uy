/** Buscar entre los renglones de una compra no mira las tildes. */
import assert from 'node:assert/strict'
import { filterLines, orderLinesByMatch } from '../../app/utils/item-lines'

const lines = [
  { description: 'ACICLOVIR (POMADA)', code: '25919', unitName: 'UNIDAD' },
  { description: 'UNGÜENTO DÉRMICO', code: '300', codeDescription: 'Pomada' },
  { description: 'Lápiz', code: '7' },
]
const names = (rows: typeof lines) => rows.map(r => r.code)

assert.deepEqual(names(filterLines(lines, 'unguento')), ['300'])
assert.deepEqual(names(filterLines(lines, 'LAPIZ')), ['7'])
assert.deepEqual(names(filterLines(lines, 'pomada unidad')), ['25919'], 'todas las palabras cuentan')
assert.deepEqual(names(filterLines(lines, '25919')), ['25919'])
assert.deepEqual(filterLines(lines, 'nada'), [])
assert.equal(filterLines(lines, '  '), lines)

assert.deepEqual(names(orderLinesByMatch(lines, 'pomada dermico')), ['300', '25919', '7'])
assert.deepEqual(names(orderLinesByMatch(lines, 'pomada')), ['25919', '300', '7'], 'un empate conserva el orden')
assert.equal(orderLinesByMatch(lines, ''), lines)

console.log('item-lines.test OK')
