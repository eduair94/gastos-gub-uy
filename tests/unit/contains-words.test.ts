/**
 * Los filtros del navegador aceptan las palabras en cualquier orden y sin tildes.
 *
 * El 24-12-2026 el filtro de organismo del explorador usaba el de Vuetify: «administracion» no mostraba
 * ninguna opción. «maciel hospital» daba 0 organismos en /buyers.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { containsWords, significantWords } from '../../shared/utils/text'

assert.ok(containsWords('Hospital Maciel', 'maciel hospital'))
assert.ok(containsWords('Administración Nacional de Educación Pública', 'administracion  publica'))
assert.ok(containsWords('Intendencia de Rocha', 'intendencia rocha'))
assert.equal(containsWords('Intendencia de Salto', 'intendencia rocha'), false)
assert.ok(containsWords('Cualquiera', ''), 'sin búsqueda se ve todo')

assert.deepEqual(significantWords('Limpieza, vigilancia de la vía'), ['limpieza', 'vigilancia', 'via'])
assert.deepEqual(significantWords('de la'), ['de', 'la'])

const plugin = readFileSync(join(__dirname, '../../app/plugins/vuetify.ts'), 'utf8')
assert.match(plugin, /VAutocomplete: \{[^}]*customFilter: containsWords/)

console.log('contains-words: ok')
