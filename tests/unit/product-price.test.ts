/**
 * El precio que la ficha de producto publica en su título, en su descripción y en su primer
 * párrafo. Una mediana sin respaldo en un resultado de Google es peor que ninguna.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { headlinePrice, MAX_PRICE_SPREAD, usablePriceUnits } from '../../app/utils/product-price'

const pill = { currency: 'UYU', unitName: 'comprimido', n: 22, p25: 1.2, p50: 1.25, p75: 2.35 }
const pool = { currency: 'UYU', unitName: 'unidad', n: 7, p25: 100, p50: 900, p75: 100 * MAX_PRICE_SPREAD + 1 }

assert.equal(headlinePrice([pill]), pill)
assert.equal(headlinePrice([pool]), null, 'dispersión alta: la mediana no describe el artículo')
assert.equal(headlinePrice([{ ...pill, n: 4 }]), null, 'muestra chica')
assert.equal(headlinePrice([{ ...pill, p25: 0 }]), null, 'sin división por cero')
assert.equal(headlinePrice([{ ...pill, unitName: '' }]), null, 'un precio sin unidad no se entiende')
assert.equal(headlinePrice([pool, pill]), null, 'no salta a la segunda referencia')
assert.equal(headlinePrice([]), null)
assert.equal(headlinePrice(undefined), null)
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
