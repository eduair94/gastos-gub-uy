/** Los vecinos de catálogo de una ficha de producto: sin repetidos y en orden. */
import assert from 'node:assert/strict'
import { mergeRelated, relatedProducts } from '../../app/server/utils/related-products'

const item = (code: string) => ({ code, name: `ARTÍCULO ${code}`, contractCount: 1 })

assert.deepEqual(
  mergeRelated([item('1'), item('2')], [item('2'), item('3')]).map(r => r.code),
  ['1', '2', '3'],
)
assert.deepEqual(mergeRelated([], []), [])

async function main(): Promise<void> {
  // Sin rubro no consulta: `{ rubroPath: undefined }` traería artículos de cualquier parte.
  assert.deepEqual(await relatedProducts('1', undefined), [])
  assert.deepEqual(await relatedProducts('1', ''), [])
  console.log('related-products.test OK')
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
