/**
 * Una empresa es una sola, aunque el registro escriba su RUT de cuatro formas.
 *
 * El 24-12-2026 la serie de gasto contaba 12.426 proveedores en 2025. Eran 10.581: el feed cambió
 * `R/…` por `R…` ese año. La nota diaria llamó «primera adjudicación» a una empresa con 69 registros.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { withdrawalReason } from '../../shared/daily/withdrawn'
import { supplierIdSpellings, supplierKey } from '../../shared/utils/supplier-id'

const RUT = '212532360016'
const keys = [`R/${RUT}`, `R/${RUT} `, `R${RUT}`, RUT].map(supplierKey)
assert.equal(new Set(keys).size, 1, 'las cuatro grafías dan una clave')
assert.equal(supplierKey('X/BRA83.472.803/0001-76'), supplierKey('XBRA83.472.803/0001-76'))
assert.notEqual(supplierKey('X/USA35-2602169'), supplierKey('X/USA35-2602160'))
for (const id of supplierIdSpellings('X/USA35-2602169')) assert.equal(supplierKey(id), 'XUSA35-2602169')
assert.deepEqual(supplierIdSpellings('sin forma de id'), ['sin forma de id'])
assert.ok(supplierIdSpellings('C/25093646 ').includes('C/25093646 '), 'el espacio final del registro no se pierde')

// Quien cuenta o agrupa empresas usa la clave. El `_id` crudo las parte en dos.
const job = (file: string) => readFileSync(join(__dirname, '../../src/jobs', file), 'utf8')
assert.match(job('refresh-spending-trend.ts'), /s: supplierKeyExpr\('\$s'\)/)
assert.match(job('refresh-analytics.ts'), /supplier: supplierKeyExpr\(AWARD_SUPPLIER_ID\)/)
assert.match(job('refresh-product-analytics.ts'), /id \? supplierKey\(id\)/)
const leads = job('lib/daily-leads.ts')
const lane = leads.slice(leads.indexOf('function leadsProveedorNuevo'), leads.indexOf('NORM_CONCENTRACION'))
assert.equal((lane.match(/"awards\.suppliers\.id": spellings/g) ?? []).length, 2, 'los antecedentes se buscan con todas las grafías')
assert.doesNotMatch(lane, /"awards\.suppliers\.id": row\.supplierId/)

// Las notas que llamaron «nueva» a una empresa con antecedentes quedan retiradas, con su motivo.
for (const slug of ['2026-09-08-doriler-sociedad-anonima', '2026-09-29-origenes-representacion-sas']) {
  assert.equal(withdrawalReason({ slug, dayKey: slug.slice(0, 10), lane: 'proveedor-nuevo' }), 'not-first')
}
for (const locale of ['es', 'en']) {
  const messages = JSON.parse(readFileSync(join(__dirname, `../../app/i18n/locales/${locale}.json`), 'utf8'))
  assert.ok(messages.dailyNote.reason['not-first'], `falta el motivo en ${locale}`)
}

console.log('supplier-key: ok')
