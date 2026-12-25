/**
 * «¿Cada vez estamos peor?»: los veredictos, los años ancla y el conteo salen de las series.
 * La pieza publica dos veredictos por indicador, y el conteo de su título se escribe a mano.
 * Corré con: npx tsx tests/unit/mejor-o-peor.test.ts
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { IndicatorRow, IndicatorVerdict } from '../../app/data/investigaciones-mejor-o-peor'
import { MOP_INDICATORS, MOP_TALLY } from '../../app/data/investigaciones-mejor-o-peor'

/** Escalas acotadas: la banda de «igual» es absoluta. El resto usa 5 % relativo. */
const ABSOLUTE_BAND: Record<string, number> = {
  'pisa-lectura': 20, 'pisa-matematica': 20, 'gini': 0.01, 'idh': 0.01, 'calificacion-soberana': 1,
  'esperanza-de-vida': 0.5,
}

function verdict(row: IndicatorRow, from: number | null): IndicatorVerdict {
  if (row.direction === 'neutral') return from === null ? 'sin-dato' : 'neutro'
  if (from === null) return 'sin-dato'
  const band = ABSOLUTE_BAND[row.key] ?? Math.abs(from) * 0.05
  if (Math.abs(row.vLast - from) <= band) return 'igual'
  return (row.vLast > from) === (row.direction === 'higherIsBetter') ? 'mejor' : 'peor'
}

for (const row of MOP_INDICATORS) {
  const at = (year: number) => row.series.find(p => p.year === year)?.value
  if (row.startYear !== null) assert.equal(row.vStart, at(row.startYear), `${row.key}: valor inicial`)
  if (row.y14 !== null) assert.equal(row.v14, at(row.y14), `${row.key}: valor de 2014`)
  assert.equal(row.vLast, at(row.lastYear), `${row.key}: último valor`)
  assert.equal(row.series.at(-1)!.year, row.lastYear, `${row.key}: el último año es el de la serie`)
  row.series.forEach((p, i) => assert.ok(!i || p.year > row.series[i - 1]!.year, `${row.key}: años en orden`))
  assert.equal(row.vs14, verdict(row, row.v14), `${row.key}: veredicto contra 2014 (${row.v14} → ${row.vLast})`)
  // Un indicador neutro sin dato de inicio se publica «sin dato», igual que los demás.
  assert.equal(row.vsStart, verdict(row, row.vStart), `${row.key}: veredicto contra el inicio (${row.vStart} → ${row.vLast})`)
}

const scorable = MOP_INDICATORS.filter(r => r.direction !== 'neutral' && r.group !== 'percepcion' && r.group !== 'transparencia')
const count = (side: 'vsStart' | 'vs14', v: IndicatorVerdict) => scorable.filter(r => r[side] === v).length
assert.equal(scorable.length, MOP_TALLY.scorable)
for (const side of ['vsStart', 'vs14'] as const) {
  assert.deepEqual(MOP_TALLY[side], {
    mejor: count(side, 'mejor'), peor: count(side, 'peor'), igual: count(side, 'igual'), sinDato: count(side, 'sin-dato'),
  }, `el conteo ${side}`)
}

// Las cifras que la prosa escribe a mano.
const page = readFileSync(join(__dirname, '../../app/pages/investigaciones/mejor-o-peor.vue'), 'utf8')
const { vsStart, vs14 } = MOP_TALLY
assert.ok(page.includes(`Contra 2004 mejoraron ${vsStart.mejor} indicadores y empeoraron ${vsStart.peor}. Contra 2014 mejoraron ${vs14.mejor}, se frenaron ${vs14.igual} y empeoraron ${vs14.peor}`))
assert.deepEqual(scorable.filter(r => r.vs14 === 'peor').map(r => r.key).sort(),
  ['desempleo', 'deuda-gobierno-central-serie-larga', 'homicidios-tasa', 'suicidios'], 'los cuatro que nombra la bajada')
const by = Object.fromEntries(MOP_INDICATORS.map(r => [r.key, r]))
const gap = (year: number) => by['satisfaccion-con-la-vida']!.series.find(p => p.year === year)!.value
  - by['pais-progresando']!.series.find(p => p.year === year)!.value
assert.deepEqual([gap(2013), gap(2018), gap(2024)], [31, 55, 46], 'la brecha de los tres años que cita')
const homicide = by['homicidios-tasa']!
assert.equal((homicide.vLast / homicide.vStart!).toFixed(1), '1.7')
const robbery = by['rapinas-tasa']!.series.filter(p => p.year >= 2019)
assert.ok(robbery.length === 7 && robbery.every((p, i) => !i || p.value < robbery[i - 1]!.value), 'seis bajas seguidas')

console.log(`ok: ${MOP_INDICATORS.length} indicadores, veredictos y conteo salen de las series`)
