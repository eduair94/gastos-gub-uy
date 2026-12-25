/**
 * Las búsquedas de palabras comunes ya no dan 500.
 *
 * El 24-12-2026 `/api/contracts?search=servicio`, «la paz» y «servicio de limpieza» cortaban a los
 * 8 s con 500. «administracion nacional», sin tildes, devolvía 0 organismos y con tildes 4.
 * La prueba simula el conteo: no necesita Mongo.
 */
import assert from 'node:assert/strict'
import { COMMON_WORD_LIMIT, everyWordClause, identifierClause, phraseClause, planSearch, purchaseOcid, searchWords, wordClause } from '../../app/server/utils/contract-search'
import { nameSearchFilter, safeRegex, sanitizeSearch, searchPattern } from '../../app/server/utils/query'

const counts: Record<string, number> = { servicio: 520_000, limpieza: 48_916, de: 2_000_000, la: 900_000, paz: 1_611, tomógrafo: 40 }
const count = async (word: string) => Math.min(counts[word] ?? 0, COMMON_WORD_LIMIT + 1)

async function main(): Promise<void> {
  // Las palabras: sin signos, sin repetir, la más larga primero.
  assert.deepEqual(searchWords('Servicio de LIMPIEZA, servicio'), ['servicio', 'limpieza', 'de'])
  assert.deepEqual(searchWords('((('), [])

  // Una palabra rara acota por el índice de texto, esté donde esté en la frase.
  assert.deepEqual(await planSearch('la paz', count), { kind: 'text', word: 'paz' })
  assert.deepEqual(await planSearch('servicio de tomógrafo', count), { kind: 'text', word: 'tomógrafo' })

  // Si todas son comunes, se recorre el índice del orden pedido.
  assert.equal((await planSearch('servicio', count)).kind, 'walk')
  assert.equal((await planSearch('servicio limpieza', count)).kind, 'walk')

  // Una palabra a medio escribir no anula la búsqueda si otra acota.
  assert.deepEqual(await planSearch('paz limpi', count), { kind: 'text', word: 'paz' })
  // Una palabra que no existe junto a una común contesta «nada» enseguida, sin recorrer todo.
  assert.deepEqual(await planSearch('servicio xyzabc', count), { kind: 'text', word: 'xyzabc' })
  assert.deepEqual(await planSearch('xyzabc', count), { kind: 'text', word: 'xyzabc' })

  // El número de compra del sitio oficial, solo o dentro del id de una publicación.
  assert.equal(purchaseOcid('1397824'), 'ocds-yfs5dr-1397824')
  assert.equal(purchaseOcid('adjudicacion-1397824'), 'ocds-yfs5dr-1397824')
  assert.equal(purchaseOcid('I509571'), 'ocds-yfs5dr-i509571')
  assert.equal(purchaseOcid('5/2021'), null)
  assert.equal(purchaseOcid('2024'), null)
  // El ocid entero y el enlace de la ficha oficial daban 0 compras.
  assert.equal(purchaseOcid('ocds-yfs5dr-1173128'), 'ocds-yfs5dr-1173128')
  assert.equal(purchaseOcid('OCDS-yfs5dr-I509571'), 'ocds-yfs5dr-i509571')
  assert.equal(purchaseOcid('https://www.comprasestatales.gub.uy/consultas/detalle/id/1173128'), 'ocds-yfs5dr-1173128')
  assert.equal(purchaseOcid('https://example.com/noticias/1173128'), null)

  // Un RUT busca por el id del proveedor, en todas sus grafías. Daba 0 compras.
  const saceem = { 'awards.suppliers.id': { $in: ['R/210002980010', 'R/210002980010 ', 'R210002980010', '210002980010'] } }
  for (const typed of ['210002980010', 'R/210002980010', 'R210002980010', '21.000298.0010']) {
    assert.deepEqual(identifierClause(typed), saceem, typed)
  }
  assert.deepEqual(identifierClause('1173128'), { ocid: 'ocds-yfs5dr-1173128' })
  assert.equal(identifierClause('servicio de limpieza'), null)

  // Un conteo que no terminó vale como palabra común. Nunca como «cero compras».
  assert.equal((await planSearch('servicio', async () => null)).kind, 'walk')

  // Las palabras por separado: cada una en cualquier campo. Las muy cortas no cuentan.
  type Clause = { $or: Record<string, RegExp>[] }
  const every = everyWordClause('Guantes de látex Maciel') as { $and: Clause[] }
  assert.equal(every.$and.length, 3)
  const purchase: Record<string, string> = { 'awards.items.description': 'GUANTE DE LATEX / GUANTES', 'buyer.name': 'Hospital Maciel' }
  const says = (clause: Clause) => clause.$or.some(field => Object.entries(field).some(([key, rx]) => rx.test(purchase[key] ?? '')))
  assert.ok(every.$and.every(says), 'el artículo y el organismo están en campos distintos')
  assert.equal(says(phraseClause('guantes maciel') as Clause), false)
  assert.equal(everyWordClause('guantes'), null)
  // Una palabra del organismo ya elegido no filtra. El nombre entero sí se acepta: nadie espera un cero.
  assert.equal(says(phraseClause('maciel') as Clause), true)
  assert.equal(says(phraseClause('maciel', ['buyer.name']) as Clause), false)
  assert.equal(says(phraseClause('guantes', ['buyer.name']) as Clause), true)
  assert.equal(says(phraseClause('hospital maciel', ['buyer.name']) as Clause), true)
  assert.equal((everyWordClause('notebook i5 16 gb') as { $and: unknown[] }).$and.length, 4, 'las cortas que dicen algo también')
  assert.doesNotThrow(() => encodeURIComponent(sanitizeSearch('a'.repeat(119) + '😀😀')!))
  assert.equal(everyWordClause('la paz'), null, 'una sola palabra que cuente no relaja nada')

  // Las comillas que envuelven la frase no se buscan. Las de adentro son parte del texto.
  for (const typed of ['"tomografo"', '«tomografo»', '“tomografo”', "'tomografo'", '« tomografo »']) {
    assert.equal(sanitizeSearch(typed), 'tomografo', typed)
  }
  for (const typed of ['"EL CHIVO" DE ANTOGNAZZA', 'caño 12"', "O'Higgins", '"']) assert.equal(sanitizeSearch(typed), typed)

  // Una frase sin letras ni números no coincide con nada.
  assert.deepEqual(await planSearch('(((', count), { kind: 'none' })

  // No cuenta más de cuatro palabras, aunque la frase sea larga.
  const asked: string[] = []
  await planSearch('uno dos tres cuatro cinco seis siete', async (w) => {
    asked.push(w)
    return 1
  })
  assert.equal(asked.length, 4)

  assert.deepEqual(wordClause('paz'), { $text: { $search: 'paz', $caseSensitive: false, $diacriticSensitive: false } })

  // Las tildes no cuentan, en ningún sentido.
  assert.ok(safeRegex('administracion nacional').test('Administración Nacional de Educación Pública'))
  assert.ok(safeRegex('ADMINISTRACIÓN').test('administracion'))
  assert.ok(safeRegex('jose').test('JOSÉ PÉREZ') && safeRegex('josé').test('JOSE PEREZ'))
  assert.ok(safeRegex('muñoz').test('MUNOZ') && safeRegex('pinguino').test('Pingüino'))
  // Una entrada escrita con la tilde como carácter aparte (NFD, típica de macOS) vale igual.
  assert.ok(safeRegex('jose\u0301').test('José'))

  // El patrón sigue siendo un literal: ningún signo del lector llega como operador.
  assert.equal(safeRegex('s.r.l').test('SXRXL'), false)
  assert.ok(safeRegex('(s.r.l.)').test('Empresa (S.R.L.)'))
  assert.doesNotThrow(() => new RegExp(searchPattern('(a+)+$[')))

  // Un carácter de control hacía fallar la consulta entera (`?search=%00` daba 500).
  assert.equal(sanitizeSearch('\u0000'), null)
  assert.equal(sanitizeSearch('a\u0000b\tc'), 'a b c')
  assert.equal(nameSearchFilter('\u0000'), null)

  console.log('contract-search.test OK')
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
