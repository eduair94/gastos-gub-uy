/**
 * Un recopilatorio suma los renglones de su evento, no la compra entera.
 *
 * El 24-12-2026 el Desfile de Llamadas publicaba $ 68,1 M y son $ 22,1 M: dos compras de tribunas traían
 * también las gradas de la Criolla. Los renglones de abajo son los de la compra i403032.
 */
import assert from 'node:assert/strict'
import { listRecopDefs, recopPeriod } from '../../app/server/utils/recopilatorios'
import { keepAwardsOf, keepMatchingLines } from '../../shared/utils/award-amounts'

const LINES: Array<[string, string | null]> = [
  ['TRIBUNAS DESFILE INAUGURAL Y SAMBA 2024', 'carnaval-montevideo'],
  ['TRIBUNAS DESFILE DE LLAMADAS 2024', 'desfile-de-llamadas'],
  ['GRADAS DESFILE DE LLAMDAS 2023', 'desfile-de-llamadas'],
  ['VALLADO LLAMADAS ADMISION 2024', 'desfile-de-llamadas'],
  ['GRADAS CRIOLLA DEL PRADO 2024', 'semana-criolla'],
  ['PLATAFORMA DESFILE INAUGURAL Y SAMBA 202', 'carnaval-montevideo'],
  ['Arrendamiento de mini-samba', null],
  ['TORRES PARA ESCENARIOS', null],
]
for (const [line, event] of LINES) {
  const hits = listRecopDefs().filter(def => new RegExp(def.query.pattern, 'i').test(line)).map(def => def.slug)
  assert.deepEqual(hits, event ? [event] : [], line)
}

// La compra se recorta antes de sumar, y la que no tiene ningún renglón del evento sale.
const stages = JSON.stringify(keepMatchingLines('criolla'))
assert.match(stages, /"_kept\.0":\{"\$exists":true\}/)
assert.match(stages, /"awards":"\$_kept"/)
assert.match(stages, /"amount\.primaryAmount":/)

// Una ficha que nombra empresas suma sólo lo que ganaron ellas: por id, por nombre exacto o por patrón.
const awards = JSON.stringify(keepAwardsOf({ ids: ['R/1'], exact: ['PRENORTE S.R.L.'], partial: [/siemm/i] }))
assert.match(awards, /\["\$\$supplier\.id",\["R\/1"\]\]/)
assert.match(awards, /\["\$\$supplier\.name",\["PRENORTE S\.R\.L\."\]\]/)
assert.match(awards, /\$regexMatch/)

const year = (y: number) => ({ year: y, count: 1, value: 1 })
assert.equal(recopPeriod([year(2022), year(2024), year(2025)]), '2022–2025')
assert.equal(recopPeriod([year(2024)]), '2024')
assert.equal(recopPeriod([]), null)

console.log('recopilatorios: ok')
process.exit(0)
