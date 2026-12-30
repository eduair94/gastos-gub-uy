// Las reglas del control automático de /comparativa.
// Run: npx tsx tests/unit/test-tender-services.ts
import assert from 'node:assert/strict'
import { acceptFound, canBeService, hostOf, isKnownHost, missingPrices, monthlyPrices, showsPrice } from '../../shared/tender-services'

assert.equal(hostOf('https://www.Gubly.com.uy/precios?x=1'), 'gubly.com.uy')
assert.equal(hostOf('no es una url'), '')

const known = ['licitaciones.alertas.uy', 'gubly.com.uy']
assert.ok(isKnownHost('alertas.uy', known), 'el dominio de arriba es el mismo servicio')
assert.ok(isKnownHost('app.gubly.com.uy', known))
assert.ok(!isKnownHost('nogubly.com.uy', known), 'un final parecido no es el mismo dominio')
assert.ok(!isKnownHost('licitaciones.uy', known))

for (const host of ['www.comprasestatales.gub.uy', 'conlatuya.checkleaked.cc', 'uy.linkedin.com', 'google.com.uy', '']) assert.ok(!canBeService(host), host)
assert.ok(canBeService('clearbid.uy'))

// Un precio parecido no es el precio.
for (const text of ['Pro USD 25 + IVA', 'PRO USD25/mes', 'usd\n 25', 'cuesta USD 25.']) assert.ok(showsPrice(text, 'USD 25'), text)
for (const text of ['USD 250', 'USD 25,50', 'USD 25.500', 'USD 125']) assert.ok(!showsPrice(text, 'USD 25'), text)
// El mismo precio escrito de otra forma no es un cambio de precio.
for (const [text, price] of [['$ 250,00', '$ 250'], ['$ 2.500 por mes', '$ 2500'], ['US$ 25', 'USD 25'], ['25 USD', 'USD 25'], ['US $25', 'USD 25'], ['USD$ 25', 'USD 25'], ['$U 300', '$ 300']] as const) assert.ok(showsPrice(text, price), text)
for (const [text, price] of [['US$ 250', '$ 250'], ['$ 25', 'USD 25'], ['AR$ 300', '$ 300'], ['€ 25', 'USD 25']] as const) assert.ok(!showsPrice(text, price), text)
assert.ok(showsPrice('Inicio 7 USD (Dólares) mensuales', '7 USD'))
assert.ok(!showsPrice('Inicio 17 USD', '7 USD'))
assert.ok(showsPrice('Desde $ 1.290,50 por mes', '$ 1.290,50'))
assert.deepEqual(missingPrices('USD 25 y USD 99', ['USD 25', 'USD 89']), ['USD 89'])

assert.deepEqual(monthlyPrices('Pro USD 30 /mes. Premium USD 95 / mes. Adjudicado $ 495.198 c/ impuestos. $ 300 UYU/mes'), ['USD 30', 'USD 95', '$ 300'])
assert.deepEqual(monthlyPrices('Inicio 7 USD (Dólares) mensuales'), ['7 USD'])
assert.deepEqual(monthlyPrices('Un contrato de USD 3.000 M'), [])

const page = 'Radar Uy\nTe avisamos por correo cada licitación\n del Estado que sirve a tu empresa. Desde $ 500 por mes. Uruguay.'
const good = { isAlertService: true, coversUruguay: true, name: 'Radar Uy', quote: 'Te avisamos por correo cada licitación del Estado que sirve a tu empresa.', price: '$ 500 por mes' }
assert.deepEqual(acceptFound(good, page, 'radar.example'), { ok: true, name: 'Radar Uy', quote: good.quote, price: '$ 500 por mes' })
const refused = (change: Partial<typeof good>, text = page) => assert.equal(acceptFound({ ...good, ...change }, text, 'radar.example').ok, false, JSON.stringify(change))
refused({ isAlertService: false })
refused({ coversUruguay: false })
refused({}, page.replace('Uruguay', 'España'))
refused({ quote: 'El mejor servicio de licitaciones del país, sin dudas.' })
refused({ name: 'Otro Nombre' })
refused({ name: '¡!' })
refused({ quote: 'Radar Uy' })
// Un precio inventado no se publica, pero no descarta el servicio.
assert.deepEqual(acceptFound({ ...good, price: 'USD 9 por mes' }, page, 'radar.example'), { ok: true, name: 'Radar Uy', quote: good.quote, price: null })

console.log('test-tender-services: OK')
