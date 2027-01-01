/** Los filtros de /api/prensa. Todo lo que llega acá lo escribe un anónimo. */
import assert from 'node:assert/strict'
import { PressQueryError, pressFilter } from '../../shared/press/query'

assert.deepEqual(pressFilter({}), {})
assert.deepEqual(pressFilter({ q: '' }), {})

assert.deepEqual(pressFilter({ q: 'Ley de Competitividad' }), { $and: [{ terms: 'ley' }, { terms: { $regex: '^competitividad' } }] })
assert.deepEqual(pressFilter({ q: '"cámara" DIPUTADOS' }), { $and: [{ terms: { $regex: '^camara' } }, { terms: { $regex: '^diputados' } }] })

// Una expresión regular no llega al motor: sólo quedan letras y números.
const hostile = JSON.stringify(pressFilter({ q: '(a+)+$ .*importador[^x]{9999}' }))
assert.equal(hostile, JSON.stringify({ $and: [{ terms: { $regex: '^importador' } }, { terms: '9999' }] }))
assert.throws(() => pressFilter({ q: 'de la' }), PressQueryError, 'sin palabras buscables no devuelve todo el archivo')
assert.throws(() => pressFilter({ q: '.*' }), PressQueryError)
assert.throws(() => pressFilter({ q: { $gt: '' } }), PressQueryError, 'un objeto en la consulta no llega a Mongo')
for (const bad of [{ q: ['a', 'b'] }, { tipo: ['oficial', 'prensa'] }, { desde: ['2026-01-01', '2026-01-02'] }, { politica: 'si' }, { para: 'x' }]) {
  assert.throws(() => pressFilter(bad), PressQueryError, `${JSON.stringify(bad)} no devuelve todo el archivo`)
}
assert.deepEqual(pressFilter({ para: 'ia' }), { $and: [{ outletId: { $nin: ['montevideo-portal', 'el-pueblo'] } }] })
assert.equal((pressFilter({ q: 'palabra '.repeat(5) + 'uno dos tres cuatro cinco seis siete ocho nueve diez once doce' }).$and as unknown[]).length, 8)

assert.deepEqual(pressFilter({ medio: 'el-pais, la-diaria' }), { $and: [{ outletId: { $in: ['el-pais', 'la-diaria'] } }] })
assert.throws(() => pressFilter({ medio: 'el-pais,lared21' }), PressQueryError)
assert.throws(() => pressFilter({ tipo: 'partidaria' }), PressQueryError)
assert.deepEqual(pressFilter({ politica: '1' }), { $and: [{ political: true }] })

// El día va entero y en hora de Montevideo.
assert.deepEqual(pressFilter({ desde: '2026-12-24', hasta: '2026-12-24' }), {
  $and: [{ publishedAt: { $gte: new Date('2026-12-24T03:00:00Z'), $lt: new Date('2026-12-25T03:00:00Z') } }],
})
assert.throws(() => pressFilter({ desde: '24/12/2026' }), PressQueryError)
assert.throws(() => pressFilter({ hasta: '2026-13-45' }), PressQueryError)
assert.throws(() => pressFilter({ desde: '2026-02-30' }), PressQueryError, 'un día que no existe no se corre al siguiente')

console.log('✅ test-press-query')
