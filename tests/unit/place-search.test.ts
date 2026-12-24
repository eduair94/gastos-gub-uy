/**
 * El buscador del mapa ofrece primero los lugares de Uruguay.
 *
 * «Salto» mostraba dos veces la ciudad de San Pablo antes que la uruguaya (24-12-2026).
 *
 * Corré: npx tsx tests/unit/place-search.test.ts
 */
import assert from 'node:assert/strict'
import { rankPlaces } from '../../app/server/utils/place-search'

const place = (display_name: string, country_code: string) => ({ display_name, address: { country_code } })

const ranked = rankPlaces([
  place('Salto, San Pablo, Brasil', 'br'),
  place('Salto, San Pablo, Brasil', 'br'),
  place('Salto, 50000, Uruguay', 'uy'),
  place('Salto, Uruguay', 'uy'),
  place('Salto, Buenos Aires, Argentina', 'ar'),
])
assert.deepEqual(ranked.map(p => p.display_name), [
  'Salto, 50000, Uruguay',
  'Salto, Uruguay',
  'Salto, San Pablo, Brasil',
  'Salto, Buenos Aires, Argentina',
])

// Un lugar de afuera se sigue encontrando, y sin nombre no se ofrece nada.
assert.deepEqual(rankPlaces([place('Rotterdam, Países Bajos', 'nl')]).length, 1)
assert.deepEqual(rankPlaces([{ lat: '1', lon: '1' }]), [])
assert.equal(rankPlaces(Array.from({ length: 9 }, (_, i) => place(`L${i}`, 'uy'))).length, 5)

console.log('OK: Uruguay primero en el buscador del mapa')
