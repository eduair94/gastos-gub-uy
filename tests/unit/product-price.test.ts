/**
 * El precio que la ficha de producto publica en su título, en su descripción y en su primer
 * párrafo. Una mediana sin respaldo en un resultado de Google es peor que ninguna.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { headlinePrice, MAX_PRICE_SPREAD, usablePriceUnits } from '../../app/utils/product-price'

const pill = { currency: 'UYU', unitName: 'comprimido', n: 22, p25: 1.2, p50: 1.25, p75: 2.35 }
const pool = { currency: 'UYU', unitName: 'unidad', n: 7, p25: 100, p50: 900, p75: 100 * MAX_PRICE_SPREAD + 1 }

assert.equal(headlinePrice({ priceUnits: [pill] }), pill)
assert.equal(headlinePrice({ priceUnits: [pool] }), null, 'dispersión alta: la mediana no describe el artículo')
assert.equal(headlinePrice({ priceUnits: [{ ...pill, n: 4 }] }), null, 'muestra chica')
assert.equal(headlinePrice({ priceUnits: [{ ...pill, p25: 0 }] }), null, 'sin división por cero')
assert.equal(headlinePrice({ priceUnits: [{ ...pill, unitName: '' }] }), null, 'un precio sin unidad no se entiende')
assert.equal(headlinePrice({ priceUnits: [pool, pill] }), null, 'no salta a la segunda referencia')
assert.equal(headlinePrice({ priceUnits: [] }), null)
assert.equal(headlinePrice(undefined), null)

// Una obra o un servicio por «unidad» es el trabajo entero: su mediana no es un precio.
const job = { ...pill, unitName: 'unidad' }
assert.equal(headlinePrice({ priceUnits: [job], isService: true }), null)
assert.equal(headlinePrice({ priceUnits: [job], rubroPath: '6.1.2.3' }), null)
assert.equal(headlinePrice({ priceUnits: [job], rubroPath: '2.6.1.1' }), job, 'un insumo por unidad sí')
const monthly = { ...pill, unitName: 'mensual' }
assert.equal(headlinePrice({ priceUnits: [monthly], isService: true }), monthly, 'por mes sí se compara')

assert.deepEqual(usablePriceUnits([pool, { ...pill, n: 4 }]), [pool])

// Los dos idiomas tienen las mismas claves y los mismos huecos.
for (const lang of ['es', 'en']) {
  const messages = JSON.parse(readFileSync(new URL(`../../app/i18n/locales/${lang}.json`, import.meta.url), 'utf8'))
  const seo = messages.seo.productDetail
  assert.ok(seo.titlePrice.includes('{name}'), lang)
  for (const hole of ['name', 'price', 'unit', 'n', 'contracts', 'contractWord', 'buyers', 'buyerWord'])
    assert.ok(seo.descriptionPrice.includes(`{${hole}}`), `${lang}: falta {${hole}}`)
  for (const hole of ['price', 'unit', 'n'])
    assert.ok(messages.products.detail.summaryPrice.includes(`{${hole}}`), `${lang}: falta {${hole}}`)
}

console.log('product-price.test OK')
