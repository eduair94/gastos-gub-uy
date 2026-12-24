/** La búsqueda de fichas no mira las tildes ni el orden de las palabras. */
import assert from 'node:assert/strict'
import { casoMatcher } from '../../app/server/utils/casos/search'
import type { CasoDef } from '../../app/server/utils/casos/types'

const caso = {
  es: { title: 'Antel Arena: el costo de la obra', dek: 'Educación y telefonía' },
  en: { title: 'Antel Arena: what it cost', dek: 'Education' },
  organisms: ['Administración Nacional de Telecomunicaciones'],
  suppliersNamed: ['SACEEM'],
  amountReported: 'US$ 118 millones',
} as unknown as CasoDef

const finds = (search: unknown): boolean => casoMatcher(search)(caso)

for (const search of ['educacion', 'educación', 'EDUCACIÓN', 'arena antel', 'antel saceem', '118 millones', '', undefined, '   ']) {
  assert.equal(finds(search), true, `«${String(search)}» tiene que encontrar la ficha`)
}
// Todas las palabras cuentan, y un signo del lector no es un operador.
for (const search of ['antel puerto', 'zzz', 'A.tel', '(']) {
  assert.equal(finds(search), false, `«${search}» no está en la ficha`)
}

console.log('caso-search.test OK')
