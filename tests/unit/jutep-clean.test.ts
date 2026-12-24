/**
 * Los reemplazos masivos mal hechos del archivo de JUTEP.
 * Run: npx tsx tests/unit/jutep-clean.test.ts
 */
import assert from 'node:assert/strict'
import { clean } from '../../src/jobs/load-jutep-omisos'

const cases: Array<[string, string | null]> = [
  ['DIRECTORECCION GENERAL DE CASINOS', 'DIRECCION GENERAL DE CASINOS'],
  ['DIRECTORECTOR', 'DIRECTOR'],
  ['DIRECTORECTORA GENERAL DEL DPTO DE ADMINIST.', 'DIRECTORA GENERAL DEL DPTO DE ADMINIST.'],
  ['Alterno Junta DIRECTORectiva', 'Alterno Junta Directiva'],
  ['DIRECTORECCIóN GENERAl DEl SISTEMA NACIONAl DE SAlUD', 'DIRECCIÓN GENERAL DEL SISTEMA NACIONAL DE SALUD'],
  ['COMISARIOGral.(R)', 'COMISARIO GRAL.(R)'],
  ['DIRECTOR', 'DIRECTOR'],
  ['Director Técnico', 'Director Técnico'],
  ['  ', null],
]
for (const [input, expected] of cases) assert.equal(clean(input), expected)

console.log('jutep-clean: OK')
