/**
 * «Licitación Pública 5/2021» encuentra esa licitación.
 *
 * Hasta el 25-12-2026 traía «Licitación Abreviada 395972/1/2021»: el índice de texto parte el número en
 * palabras. La búsqueda de la portada no traía nada.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { procedureTitles } from '../../app/server/utils/procedure-search'
import { exactFilter, searchContracts } from '../../app/server/utils/search-contracts'

const ROOT = join(__dirname, '../..')

async function main(): Promise<void> {
  // Las formas en que la gente lo escribe llegan al título guardado.
  for (const typed of ['Licitación Pública 5/2021', 'licitacion publica 5/2021', 'Licitación Pública Nº 5/2021', 'LP N° 5/2021', 'lp 5/2021', 'Licitación Pública Nro. 5/2021', 'licitación pública número 5/2021']) {
    const titles = procedureTitles(typed)
    assert.ok(titles?.includes('Licitación Pública 5/2021'), typed)
    assert.ok(!titles?.includes('Licitación Abreviada 5/2021'), typed)
  }

  // Sin tipo valen todos. Una palabra del tipo alcanza: «licitación» termina en «n» y no es «nº».
  assert.ok(procedureTitles('5/2021')?.includes('Compra Directa 5/2021'))
  assert.ok(procedureTitles('licitación 5/2021')?.includes('Licitación Abreviada 5/2021'))
  // Números con letra o con lote.
  assert.ok(procedureTitles('licitación abreviada j101995/2021')?.includes('Licitación Abreviada J101995/2021'))
  assert.ok(procedureTitles('Licitación Abreviada 395972/1/2021')?.includes('Licitación Abreviada 395972/1/2021'))

  // Lo que no nombra un procedimiento sigue por la búsqueda de palabras.
  for (const other of ['2024', '5/21', 'ordenanza 5/2021', 'servicio de limpieza', '', '24/7']) {
    assert.equal(procedureTitles(other), null, other)
  }

  // La portada: el título exacto contesta sin tocar el índice de texto.
  const calls: Record<string, unknown>[] = []
  const found = await searchContracts('LP 5/2021', async (f) => { calls.push(f); return [{ id: 'a' }] })
  assert.deepEqual(found, { hits: [{ id: 'a' }], match: 'word' })
  assert.equal(calls.length, 1)
  assert.ok('tender.title' in calls[0]!)
  // Un número que nadie usó sigue por palabras.
  calls.length = 0
  await searchContracts('LP 5/2021', async (f) => { calls.push(f); return '$text' in f ? [{ id: 'b' }] : [] })
  assert.ok('$text' in calls[1]!)
  // Un RUT o un número de compra tampoco pasan por la regex sin ancla: tardaba 3 s y no traía nada.
  assert.ok('awards.suppliers.id' in exactFilter('210002980010')!)
  assert.deepEqual(exactFilter('1173128'), { ocid: 'ocds-yfs5dr-1173128' })
  assert.equal(exactFilter('servicio de limpieza'), null)

  // El título exacto necesita su índice: sin él la consulta recorre 2,2 M de registros.
  assert.match(readFileSync(join(ROOT, 'scripts/ensure-indexes.ts'), 'utf8'), /key: \{ 'tender\.title': 1 \}/)
  console.log('procedure-search: ok')
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
