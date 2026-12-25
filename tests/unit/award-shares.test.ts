/**
 * Cada empresa y cada artículo suman lo suyo, no la compra entera. Sin base ni red.
 * Run: npx tsx tests/unit/award-shares.test.ts
 *
 * La expresión de Mongo se midió contra producción el 24-12-2026: en 96.688 compras de 2023, las partes
 * suman el total al centavo. Acá se vigila que nadie vuelva a sumar el total después de un `$unwind`.
 */
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { supplierShares } from '../../shared/utils/award-amounts'
import { matchedPriceJump, type PricePair } from '../../src/jobs/lib/daily-leads'
import { PUBLISHED_NOTES, WITHDRAWN_NOTES, withdrawalReason, withoutWithdrawnNotes } from '../../shared/daily/withdrawn'

for (const file of [
  'src/jobs/lib/daily-leads.ts', 'src/jobs/refresh-dept-indicators.ts',
  'src/jobs/refresh-integrity-signals.ts', 'app/server/utils/cross-reference.ts', 'app/server/api/contracts/stats.get.ts',
]) {
  const source = readFileSync(file, 'utf8').replace(/['"]/g, '"')
  for (const piece of source.split('$unwind: "$awards').slice(1)) {
    const stage = piece.slice(0, piece.indexOf('$sort:') + 1 || 1500)
    assert.doesNotMatch(stage, /\$(sum|addToSet|push): (SPENT_AMOUNT|"\$amount\.primaryAmount"|\{ o: )/, `${file}: suma la compra entera después de un $unwind`)
  }
}

// Un ajuste repite la compra que ya está en su adjudicación. Todo job que suma compras lo saltea, con la
// regla compartida o pidiendo sólo adjudicaciones. /gastos/2026 publicaba $ 10.850 M de más por uno.
const summers = [
  ...readdirSync('src/jobs').filter(f => f.endsWith('.ts')).map(f => `src/jobs/${f}`),
  ...readdirSync('src/jobs/lib').filter(f => f.endsWith('.ts')).map(f => `src/jobs/lib/${f}`),
  'app/server/api/analytics/intendencias.get.ts',
].filter(f => /\$sum: [^\n]*(amount\.primaryAmount|\$ta\.v)/.test(readFileSync(f, 'utf8')))
assert.ok(summers.length >= 5, `sólo ${summers.length} archivos que suman`)
for (const file of summers) {
  assert.match(readFileSync(file, 'utf8'), /WITHOUT_AMENDMENTS|tag["']?: ["']award["']/, `${file}: suma los ajustes además de la adjudicación`)
}

// Una compra en dos monedas se reparte por valor y no por número: USD 100 pesan más que $ 100.
const weights = JSON.stringify(supplierShares('$amount.primaryAmount'))
assert.match(weights, /"case":\{"\$eq":\["\$\$item\.unit\.value\.currency","USD"\]\},"then":40/)

// Precio: cada empresa contra sí misma.
const pair = (before: number, after: number): PricePair => ({ before: [before], after: [after] })
const eight = (ratio: number) => Array.from({ length: 8 }, (_, i) => pair(100 + i, (100 + i) * ratio))
assert.deepEqual(matchedPriceJump(eight(2)), { ratio: 2, pairs: 8, rising: 8 })
assert.equal(matchedPriceJump(eight(2).slice(1)), null, 'siete empresas no alcanzan')
assert.equal(matchedPriceJump(eight(1.05)), null, 'la inflación no es un salto')
assert.equal(matchedPriceJump(eight(50)), null, 'cincuenta veces es un cambio de envase')
assert.equal(matchedPriceJump([...eight(2).slice(0, 5), pair(1, 1), pair(1, 1), pair(1, 1)]), null, 'subieron pocas')
assert.equal(matchedPriceJump([...eight(1.6).slice(0, 5), pair(1, 40), pair(1, 50), pair(1, 60)]), null, 'no hay un cambio, hay varios')

// Las notas retiradas
const note = { slug: '2026-08-23-servicio-de-guardia-de-seguridad', dayKey: '2026-08-23', lane: 'salto-precio' }
assert.equal(withdrawalReason(note), 'mixed-price')
assert.equal(withdrawalReason({ ...note, lane: 'concentracion-rubro' }), 'shared-amount')
assert.equal(withdrawalReason({ ...note, lane: 'oferente-unico' }), null)
assert.equal(withdrawalReason({ ...note, lane: 'pico-organismo' }), 'wide-window')
assert.equal(withdrawalReason({ slug: '2026-10-02-intendencia-de-salto', dayKey: '2026-10-02', lane: 'pico-organismo' }), null)
assert.equal(withdrawalReason({ ...note, dayKey: '2026-12-25' }), null, 'el método nuevo sí se publica')
// Doriler ya vendía desde antes con la otra grafía de su RUT.
assert.equal(withdrawalReason({ slug: '2026-09-08-doriler-sociedad-anonima', dayKey: '2026-09-08', lane: 'proveedor-nuevo' }), 'not-first')
assert.equal(withdrawalReason({ slug: '2026-09-17-gestion-de-proyecto-otras-manos', dayKey: '2026-09-17', lane: 'proveedor-nuevo' }), null)
assert.deepEqual(PUBLISHED_NOTES, { status: 'published', $nor: [WITHDRAWN_NOTES] })

const issue = { dayKey: '2026-08-23', title: 'Salto de 602,7 veces', excerpt: 'x', notes: [note, { slug: 'a', lane: 'oferente-unico' }] }
const cleaned = withoutWithdrawnNotes(issue)
assert.equal(cleaned.title, 'Edición del 23-08-2026')
assert.doesNotMatch(cleaned.excerpt, /\d/)
assert.deepEqual([cleaned.notes!.length, cleaned.withdrawnNotes], [1, 1])
const kept = withoutWithdrawnNotes({ ...issue, notes: [issue.notes[1]!] })
assert.deepEqual([kept.title, kept.withdrawnNotes], ['Salto de 602,7 veces', 0])

console.log('award-shares: OK')
process.exit(0)
