/**
 * Cada empresa y cada artículo suman lo suyo, no la compra entera. Sin base ni red.
 * Run: npx tsx tests/unit/award-shares.test.ts
 *
 * La expresión de Mongo se midió contra producción el 24-12-2026: en 96.688 compras de 2023, las partes
 * suman el total al centavo. Acá se vigila que nadie vuelva a sumar el total después de un `$unwind`.
 */
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { supplierShares, WITHOUT_AMENDMENTS } from '../../shared/utils/award-amounts'
import { ledgerStages } from '../../app/server/utils/cross-reference'
import { SPENDING_STAGES } from '../../shared/utils/release-stages'
import { IS_IMPOSSIBLE, IS_INCOME, IS_PRICED_AMENDMENT, SPENT_AMOUNT } from '../../app/server/utils/spent-amount'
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

// Un ajuste repite la compra que ya está en su adjudicación. Todo pipeline que suma compras lo saltea, con la
// regla compartida o pidiendo sólo adjudicaciones. /gastos/2026 publicaba $ 10.850 M de más por uno.
const jobFiles = ['src/jobs', 'src/jobs/lib'].flatMap(dir => readdirSync(dir).filter(f => f.endsWith('.ts')).map(f => `${dir}/${f}`))
const SUMS_PURCHASES = /\$sum: [^\n]*(amount\.primaryAmount|\$ta\.v)/
const SKIPS_AMENDMENTS = /WITHOUT_AMENDMENTS|IS_AMENDMENT|tag["']?: ["']award["']/
/** Las constantes y funciones del archivo que llevan la regla: `AWARD_MATCH`, `pricedCapped`, `expenseWindow()`. */
const rulesOf = (source: string) => [...source.matchAll(/^( *)(?:export )?(?:const|function) (\w+)[^\n]*\{\n([\s\S]*?)^\1\}/gm)]
  .filter(([, , , body]) => SKIPS_AMENDMENTS.test(body!) && !/\.aggregate\b/.test(body!))
  .map(([, , name]) => name!)
// Las de `src/jobs/lib` se importan en los jobs.
const sharedRules = jobFiles.flatMap(f => rulesOf(readFileSync(f, 'utf8'))).filter(name => name === name.toUpperCase())
let summing = 0
for (const file of [...jobFiles, 'app/server/api/analytics/intendencias.get.ts']) {
  const source = readFileSync(file, 'utf8')
  const rules = [...rulesOf(source), ...sharedRules]
  // Cada trozo va desde la palabra `pipeline` o `aggregate` hasta la siguiente.
  for (const piece of source.split(/(?=\bpipeline\b[^\n]*= \[|\.aggregate\b)/).slice(1)) {
    const lines = piece.split('\n')
    // La regla vale en el filtro del pipeline o en la suma misma, no en la suma de al lado.
    const filters = lines.filter(line => !line.includes('$sum:')).join('\n')
    for (const line of lines.filter(line => SUMS_PURCHASES.test(line))) {
      summing++
      const text = `${filters}\n${line}`
      const skips = SKIPS_AMENDMENTS.test(text) || rules.some(name => new RegExp(`\\b${name}\\b`).test(text))
      assert.ok(skips, `${file}: suma los ajustes además de la adjudicación en\n${line.trim()}`)
    }
  }
}
assert.ok(summing >= 8, `sólo ${summing} sumas de compras`)

// La ficha de un organismo lista sus compras más grandes y suma sus renglones.
assert.match(readFileSync('app/pages/buyers/[id].vue', 'utf8'), /tag: toQueryListParam\(SPENDING_STAGES\)/)
assert.deepEqual(SPENDING_STAGES, ['award', 'tender'])

// La regla, aplicada a registros. Cubre sólo los operadores que usa spent-amount.ts.
type Row = { tag?: string[], amount?: { primaryAmount?: number } }
const evaluate = (expr: any, row: Row): any => {
  if (typeof expr === 'string' && expr.startsWith('$')) return expr.slice(1).split('.').reduce((o: any, k) => o?.[k], row)
  if (Array.isArray(expr)) return expr.map(e => evaluate(e, row))
  if (expr === null || typeof expr !== 'object') return expr
  const [[operator, args]] = Object.entries(expr) as [[string, any]]
  const v = [evaluate(args, row)].flat()
  switch (operator) {
    case '$and': return v.every(Boolean)
    case '$or': return v.some(Boolean)
    case '$not': return !v[0]
    case '$isNumber': return typeof v[0] === 'number'
    case '$gte': return v[0] !== undefined && v[0] >= v[1]
    case '$lt': return v[0] === undefined || v[0] < v[1]
    case '$lte': return v[0] === undefined || v[0] <= v[1]
    case '$ne': return v[0] !== v[1]
    case '$ifNull': return evaluate(args[0], row) ?? evaluate(args[1], row)
    case '$in': return evaluate(args[1], row).includes(evaluate(args[0], row))
    case '$cond': return evaluate(args[evaluate(args[0], row) ? 1 : 2], row)
    default: throw new Error(`operador sin cubrir: ${operator}`)
  }
}
const row = (tag: string[] | undefined, primaryAmount?: number): Row => ({ ...(tag ? { tag } : {}), amount: primaryAmount === undefined ? {} : { primaryAmount } })
const outcome = (r: Row) => [SPENT_AMOUNT, IS_IMPOSSIBLE, IS_INCOME, IS_PRICED_AMENDMENT].map(e => evaluate(e, r) ?? null)
assert.deepEqual(outcome(row(['award'], 100)), [100, false, false, false])
assert.deepEqual(outcome(row(['tender'], 100)), [100, false, false, false], 'un llamado con monto se suma')
assert.deepEqual(outcome(row(undefined, 100)), [100, false, false, false], 'sin etapa se suma')
assert.deepEqual(outcome(row(['award'])), [null, false, false, false])
assert.deepEqual(outcome(row(['award'], 6e10)), [null, true, false, false])
assert.deepEqual(outcome(row(['award'], -5)), [null, false, true, false])
for (const amount of [100, 6e10, -5]) {
  assert.deepEqual(outcome(row(['awardUpdate'], amount)), [null, false, false, true], 'un ajuste sale en un solo grupo')
}
assert.deepEqual(outcome(row(['awardUpdate'])), [null, false, false, false])
// Un 0 es «no informa monto»: ni entra en el promedio ni explica un total en 0.
for (const tag of ['award', 'tender', 'awardUpdate']) assert.deepEqual(outcome(row([tag], 0)), [null, false, false, false])

// Las lecturas que ordenan por monto o arman la base de otra suma, sin `$sum` a la vista.
const READS_WITHOUT_RULE = new Set(['LabelRow']) // sólo nombres de organismos
for (const file of ['refresh-spending-trend.ts', 'refresh-topic-spending.ts', 'refresh-dept-indicators.ts', 'refresh-organism-groups.ts'].map(f => `src/jobs/${f}`)) {
  const source = readFileSync(file, 'utf8')
  // Un filtro o un pipeline armado antes de la lectura está justo encima de ella.
  for (const read of source.matchAll(/ReleaseModel\.(?:find|aggregate)\b(?:<(\w+)>)?/g)) {
    if (READS_WITHOUT_RULE.has(read[1] ?? '')) continue
    const named = /^[^(]*\((\w+)[,)]/.exec(source.slice(read.index + read[0].length - 1))?.[1]
    const text = named ? source.slice(source.lastIndexOf(`const ${named}`, read.index), read.index) : source.slice(read.index + 1).split('ReleaseModel.')[0]!
    assert.match(text, /WITHOUT_AMENDMENTS|pricedCapped/, `${file}: lee compras con sus ajustes en «${source.slice(read.index, read.index + 120)}»`)
  }
}
assert.deepEqual(ledgerStages(5)[0], { $match: WITHOUT_AMENDMENTS })
assert.match(readFileSync('app/server/api/open-calls/[compraId]/recent-awards.get.ts', 'utf8'), /'awards\.items\.classification\.id': code, 'tag': 'award'/)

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
