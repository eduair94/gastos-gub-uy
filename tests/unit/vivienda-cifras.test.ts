/**
 * La aritmética de «La vivienda que el Estado no compra». El 24-12-2026 un porcentaje del texto no
 * salía de sus propias cifras, y el gráfico usaba un número que el texto descartaba.
 */
import assert from 'node:assert/strict'
import { VP_BY_TYPE, VP_COMPOSICION, VP_POR_DEPARTAMENTO, VP_STOCK, VP_TAX_LINES, vpContent } from '../../app/data/investigaciones-vivienda'

const value = (line: string, edition: string, year: number) =>
  VP_TAX_LINES.find(l => l.key === line)!.series.find(s => s.edition === edition)!.points.find(p => p.year === year)!.value
const pct = (a: number, b: number) => Math.round((a / b - 1) * 100)

const texts = { es: JSON.stringify(vpContent('es')), en: JSON.stringify(vpContent('en')) }

const over = pct(value('irae', '2019-2022', 2022), value('irae', '2021-2024', 2022))
const under = -pct(value('irae', '2021-2024', 2024), value('irae', '2022-2025', 2024))
assert.ok(texts.es.includes(`quedó un ${over}% por encima`) && texts.en.includes(`${over}% too high`), `proyección de 2022: ${over}%`)
assert.ok(texts.es.includes(`quedó un ${under}% por debajo`) && texts.en.includes(`${under}% too low`), `proyección de 2024: ${under}%`)
const growth = (value('itp', '2022-2025', 2025) / value('itp', '2022-2025', 2022)).toFixed(1)
assert.ok(texts.es.includes(`se multiplica por ${growth.replace('.', ',')}`) && texts.en.includes(`multiplies by ${growth}`))

assert.equal(VP_STOCK.proyectosPromovidos + VP_STOCK.proyectosEnEstudio + VP_STOCK.proyectosNoRealizados, VP_STOCK.proyectosIngresados)
assert.equal(VP_COMPOSICION.monoambiente + VP_COMPOSICION.unDormitorio + VP_COMPOSICION.resto, VP_COMPOSICION.total)
assert.ok(VP_POR_DEPARTAMENTO.every(d => d.usd > 0 && d.ui > 0), 'un dato que falta no se guarda como cero')

// El texto dice que ante la contradicción de la ANV se publica el cuadro.
assert.equal(VP_BY_TYPE.find(x => x.key === 'tres')!.usd, 254980)

console.log('vivienda-cifras: ok')
