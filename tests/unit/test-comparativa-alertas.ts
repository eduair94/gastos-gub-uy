import assert from 'node:assert/strict'
import { ESTABLISHED, PROVIDERS } from '../../app/data/comparativa-alertas'

const ids = PROVIDERS.map(provider => provider.id)
assert.equal(new Set(ids).size, ids.length, 'provider ids must be unique')

for (const provider of PROVIDERS) {
  assert.ok(ESTABLISHED[provider.id], `missing domain-age evidence for ${provider.id}`)
}

const tenderis = PROVIDERS.find(provider => provider.id === 'tenderis')
assert.ok(tenderis, 'Tenderis must be included')
assert.equal(tenderis.group, 'core')
assert.equal(tenderis.entryPaid?.amount, 69)
assert.equal(tenderis.entryPaid?.currency, 'USD')
assert.equal(tenderis.features.aiPliego, 'si')
assert.equal(tenderis.features.emailAlerts, 'si')
assert.equal(tenderis.features.api, 'si')
assert.equal(ESTABLISHED.tenderis?.year, 2026)

const proveedorUy = PROVIDERS.find(provider => provider.id === 'proveedoruy')
assert.ok(proveedorUy, 'ProveedorUY must be included')
assert.equal(proveedorUy.entryPaid?.currency, 'UYU')
assert.match(proveedorUy.entryPaid?.text ?? '', /^\$U /)
assert.equal(proveedorUy.features.whatsappTelegram, 'no')
assert.equal(proveedorUy.confidence, 'alta')
assert.match(proveedorUy.coverage.es, /histórico por RUT/)
assert.match(proveedorUy.ux.es, /precios adjudicados/)
assert.ok(proveedorUy.plans.every(plan => plan.currencyInferred !== true))

assert.equal(ESTABLISHED.gubly?.year, 2026)
// Leído en su sitio el 29-12-2026: suma intendencias y organismos que publican fuera de ARCE.
const gubly = PROVIDERS.find(provider => provider.id === 'gubly')
assert.match(gubly?.coverage.es ?? '', /19 intendencias/)
assert.doesNotMatch(gubly?.coverage.es ?? '', /Sólo ARCE/)
assert.equal(ESTABLISHED.dsoluciones?.year, 2024)
assert.equal(ESTABLISHED.licitaia?.year, 2026)

console.log('test-comparativa-alertas: OK')
