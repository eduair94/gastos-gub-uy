/**
 * El 1 de enero de 2027 el sitio habría abierto en 2026 como «último año completo». A ese año le
 * faltan Montevideo, Canelones, la ANP, ANCAP y el BROU: el 21,8 % de las compras de 2025.
 */
import assert from 'node:assert/strict'
import { bodiesMissingIn, type BodyYears } from '../../shared/utils/year-coverage'

const body = (name: string, ...byYear: [number, number][]): BodyYears => ({ name, byYear })

// Las compras reales de las intendencias más grandes, el 24-12-2026.
const intendencias = [
  body('Canelones', [2024, 1669], [2025, 1554], [2026, 0]),
  body('Montevideo', [2024, 29079], [2025, 19584], [2026, 82]),
  body('Maldonado', [2024, 1900], [2025, 2000], [2026, 1950]),
]
assert.deepEqual(bodiesMissingIn(2026, intendencias), ['Montevideo', 'Canelones'], 'del más grande al más chico')
assert.deepEqual(bodiesMissingIn(2025, intendencias), [], 'una baja de un tercio no es una ausencia')

// Un organismo chico que se va no vuelve incomparable el año.
assert.deepEqual(bodiesMissingIn(2026, [body('Chico', [2025, 100]), body('Grande', [2025, 5000], [2026, 4000])]), [])
// Menos de 20 compras: entra y sale sin que importe.
assert.deepEqual(bodiesMissingIn(2026, [body('Mínimo', [2025, 19])]), [])
// Sin año anterior no hay con qué comparar.
assert.deepEqual(bodiesMissingIn(2026, [body('Nuevo', [2026, 500])]), [])
assert.deepEqual(bodiesMissingIn(2026, []), [])
// El que sigue ausente sigue faltando, aunque el año anterior tampoco haya publicado.
const absent = [body('Ausente', [2025, 5000], [2026, 0], [2027, 0]), body('Resto', [2025, 5000], [2026, 5000], [2027, 5000])]
assert.deepEqual(bodiesMissingIn(2027, absent), ['Ausente'])
// Si vuelve, el año está completo. El incompleto sigue siendo el anterior.
const back = [body('Vuelve', [2025, 5000], [2026, 0], [2027, 4800]), body('Resto', [2025, 5000], [2026, 5000], [2027, 5000])]
assert.deepEqual([bodiesMissingIn(2026, back), bodiesMissingIn(2027, back)], [['Vuelve'], []])
// En 2008 y 2009 cambió la mitad de los organismos: la regla no aplica.
assert.deepEqual(bodiesMissingIn(2008, [body('Viejo', [2007, 500])]), [])

console.log('year-coverage: ok')
