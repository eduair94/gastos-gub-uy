import assert from 'node:assert/strict'
import { DIMENSIONS, DISMISSED_HOSTS, ESTABLISHED, GUIDE, PROVIDERS, VERIFIED_ON } from '../../app/data/comparativa-alertas'
import { hostOf, isKnownHost, showsPrice } from '../../shared/tender-services'

const ids = PROVIDERS.map(provider => provider.id)
assert.equal(new Set(ids).size, ids.length, 'provider ids must be unique')
assert.match(VERIFIED_ON, /^\d{4}-\d{2}-\d{2}$/)

for (const provider of PROVIDERS) {
  assert.ok(ESTABLISHED[provider.id], `missing domain-age evidence for ${provider.id}`)
  assert.ok(provider.sources.length, `${provider.id} no tiene fuente`)
  assert.equal(provider.reachable, provider.group !== 'unverified', `${provider.id}: un sitio caído va en «unverified»`)
  assert.ok(!isKnownHost(hostOf(provider.url), DISMISSED_HOSTS), `${provider.id} está descartado y tiene ficha`)
  if (provider.group === 'core') assert.ok(provider.entryPaid && provider.priceCheck, `${provider.id}: la tabla necesita un precio que el job pueda controlar`)
  // El precio que controla el job tiene que ser el que muestra la ficha.
  if (provider.priceCheck && provider.entryPaid) {
    const { amount, currency, text } = provider.entryPaid
    assert.ok(showsPrice(text, `${currency} ${amount}`), `${provider.id}: ${text} no es ${currency} ${amount}`)
    // Una página escribe sus dólares con «$» a secas.
    assert.ok([`${currency} ${amount}`, `$ ${amount}`].some(price => showsPrice(provider.priceCheck!.prices[0]!, price)), `${provider.id}: el job controla otro precio`)
  }
}
// El sitio es árbitro: no figura en la tabla.
assert.ok(!PROVIDERS.some(p => /checkleaked|conlatuya/.test(p.url)))
assert.equal(new Set(DIMENSIONS.map(d => d.key)).size, DIMENSIONS.length)

for (const need of GUIDE) for (const pick of need.picks) {
  const provider = PROVIDERS.find(p => p.id === pick.providerId)
  assert.ok(provider?.reachable, `la guía recomienda ${pick.providerId}, que no tiene ficha o no responde`)
}

// Leído en cada sitio el 29-12-2026. Tenderis bajó el plan Básico de USD 69 + IVA a USD 35.
const by = (id: string) => PROVIDERS.find(p => p.id === id)!
assert.equal(by('tenderis').entryPaid?.amount, 35)
assert.equal(by('clearbid').features.aiPliego, 'si')
assert.equal(by('ialicitaciones').group, 'regional')
// ProveedorUY no resuelve desde el 20-12-2026: sale de la tabla, no del registro.
assert.equal(by('proveedoruy').group, 'unverified')
assert.match(by('gubly').coverage.es, /19 intendencias/)
assert.equal(ESTABLISHED.gubly?.year, 2026)
assert.equal(ESTABLISHED.dsoluciones?.year, 2024)
assert.equal(ESTABLISHED.licitaia?.year, 2026)

console.log('test-comparativa-alertas: OK')
