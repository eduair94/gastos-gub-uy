/**
 * La cuenta del simulador y las cifras que la prosa escribe a mano.
 *
 * Run: npx tsx tests/unit/investigaciones-incapacidad.test.ts
 */
import assert from 'node:assert/strict'
import {
  IN_ALTAS_EDAD, IN_CUOTA_ESTADO, IN_CUOTA_LEGAL, IN_DESCUENTOS, IN_EFECTOS, IN_INGRESO_LIBRE, IN_PENSION,
  IN_SERIE, IN_USO, IN_VUELTA, inContent, inSources, reglaActual, reglaGradual,
} from '../../app/data/investigaciones-incapacidad'

// Ley 17.847, art. 1: entera hasta tres pensiones y 33 % sobre el excedente.
assert.equal(IN_INGRESO_LIBRE, 55725)
assert.equal(reglaGradual(IN_PENSION, 0).total, 18575)
assert.equal(reglaGradual(IN_PENSION, 55725).total, 74300)
assert.equal(Math.round(reglaGradual(IN_PENSION, 70000).total), 83864)
assert.equal(Math.round(reglaGradual(IN_PENSION, 90000).total), 97264)
assert.equal(reglaGradual(IN_PENSION, 200000).prestacion, 0, 'la prestación no baja de cero')

// Con la regla gradual ganar más nunca deja menos. Con la de hoy, sí.
for (let w = 0; w < 200000; w += 500) assert.ok(reglaGradual(30000, w + 500).total > reglaGradual(30000, w).total)
assert.equal(reglaActual(30000, 0), 30000)
assert.equal(reglaActual(30000, 25000), 25000)

const total = IN_ALTAS_EDAD.reduce((n, a) => n + a.n, 0)
const menores50 = IN_ALTAS_EDAD.filter(a => a.menor50).reduce((n, a) => n + a.n, 0)
assert.equal(total, 3553)
assert.equal((menores50 / total * 100).toFixed(1), '12.6')
assert.equal(((total - menores50) / total * 100).toFixed(1), '87.4')
assert.equal(IN_ALTAS_EDAD.slice(0, 4).reduce((n, a) => n + a.n, 0), 1808)
IN_SERIE.forEach((s, i) => assert.equal(s.year, 1998 + i))
assert.ok(IN_CUOTA_ESTADO.every(([, v]) => v < IN_CUOTA_LEGAL), '«no llegó a su propia cuota»')

for (const locale of ['es', 'en']) {
  const c = inContent(locale)
  const text = JSON.stringify(c)
  const num = (n: number) => n.toLocaleString(locale === 'en' ? 'en-US' : 'de-DE')
  for (const n of [IN_INGRESO_LIBRE, 6489, 1808, 3553, 3278]) assert.ok(text.includes(num(n)), `${locale}: falta ${num(n)}`)
  for (const x of [...IN_DESCUENTOS, ...IN_VUELTA]) assert.ok(c.mundo.paises[x.key], `${locale}: país ${x.key}`)
  for (const x of IN_EFECTOS) assert.ok(c.evidencia.efectos[x.key], `${locale}: efecto ${x.key}`)
  for (const x of IN_USO) assert.ok(c.evidencia.uso[x.key], `${locale}: uso ${x.key}`)
  assert.ok(inSources(locale).every(g => g.title && g.items.every(s => s.label && /^https?:\/\//.test(s.url))))
}

const es = inContent('es')
const en = inContent('en')
assert.equal(es.propuestas.items.length, en.propuestas.items.length)
assert.equal(es.linea.hitos.length, en.linea.hitos.length)
assert.equal(es.huecos.items.length, en.huecos.items.length)

console.log('PASS investigaciones-incapacidad')
