import assert from 'node:assert/strict'
import { hasStaleCurrency, parseItemFeatures, parseBuyObject, withoutForeignMoney } from '../../shared/utils/item-features'

const html = `
<p class="buy-object">Solución bicarbonatada molar</p>
<h3 class="buy-item-title-small">Ítem Nº&nbsp;1</h3>
<table><caption>Características del Ítem Nº 1</caption><tbody>
<tr><td>Marca</td><td>FARMACO URUGUAYO</td></tr>
<tr><td>Concentraci&oacute;n</td><td>8.4 %</td></tr>
<tr><td>Presentaci&oacute;n</td><td>CAJA</td></tr>
<tr><td>Medida presentaci&oacute;n</td><td>72 ENVASE FLEXIBLE</td></tr>
</tbody></table>
<ul><li>Variación:</li><li><strong>72 ENVASES 100 ML</strong></li></ul>
<table><caption>Características del Ítem Nº 1</caption><tbody>
<tr><td>Marca</td><td>FARMACO URUGUAYO</td></tr>
<tr><td>Presentaci&oacute;n</td><td>CAJA</td></tr>
</tbody></table>`

const items = parseItemFeatures(html)
assert.equal(items.length, 1, 'one item')
assert.equal(items[0]!.nro, 1, 'nro parsed')
const f = Object.fromEntries(items[0]!.features.map(x => [x.name, x.value]))
assert.equal(f['Marca'], 'FARMACO URUGUAYO', 'marca')
assert.equal(f['Concentración'], '8.4 %', 'concentración decoded')
assert.equal(f['Presentación'], 'CAJA', 'presentación decoded')
assert.equal(items[0]!.features.length, 4, 'repeated award tables are deduplicated')
assert.equal(items[0]!.variation, '72 ENVASES 100 ML', 'variación')
assert.equal(parseBuyObject(html), 'Solución bicarbonatada molar', 'object')
// Una ficha guardada antes del arreglo puede decir «$ 9.900.000» por una compra en guaraníes (432064).
const old = { fetchedAt: '2026-08-07T18:31:19Z', items: [{ grossTotal: { amount: 9_900_000, currency: 'UYU' } }] }
assert.equal(hasStaleCurrency(old, ['PYG']), true, 'se vuelve a leer')
assert.equal(hasStaleCurrency(old, ['UYU']), false, 'coincide con la compra')
assert.equal(hasStaleCurrency(old, []), false, 'la compra no dice su moneda')
assert.equal(hasStaleCurrency({ ...old, items: [], total: { amount: 1, currency: 'UYU' } }, ['USD']), true)
assert.equal(hasStaleCurrency({ ...old, fetchedAt: '2027-01-02T00:00:00Z' }, ['PYG']), false, 'una ficha nueva no se relee en cada visita')

// Mientras no se pueda releer, los guaraníes no se muestran como pesos.
const clean = withoutForeignMoney({ total: { amount: 5, currency: 'UYU' }, items: [{ nro: 1, features: [], netUnitPrice: { amount: 1, currency: 'UYU' }, grossTotal: { amount: 2, currency: 'PYG' } }] }, ['PYG'])
assert.equal(clean.total, null)
assert.equal(clean.items![0]!.netUnitPrice, undefined)
assert.deepEqual(clean.items![0]!.grossTotal, { amount: 2, currency: 'PYG' })

console.log('item-features.test OK')
