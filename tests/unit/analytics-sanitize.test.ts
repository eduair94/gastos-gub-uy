import assert from 'node:assert/strict'
import { sanitizeParams } from '../../app/composables/useAnalytics'

// Un valor común sigue cortado en 100 caracteres, el tope de GA4.
const long = 'x'.repeat(150)
assert.equal((sanitizeParams({ label: long }).label as string).length, 100, 'valor común: 100')

// page_location llega entera hasta 1000: cortarla le manda a GA4 otra página.
const url = `https://conlatuya.checkleaked.cc/contracts?${'buyer=Intendencia+de+Montevideo&'.repeat(5)}page=2`
assert.ok(url.length > 100, 'la URL de prueba supera 100')
assert.equal(sanitizeParams({ page_location: url }).page_location, url, 'page_location entera')
assert.equal((sanitizeParams({ page_location: 'h'.repeat(1200) }).page_location as string).length, 1000, 'page_location: 1000')
assert.equal((sanitizeParams({ page_referrer: 'h'.repeat(500) }).page_referrer as string).length, 420, 'page_referrer: 420')

// Las reglas de privacidad no cambian para los campos largos.
assert.equal(sanitizeParams({ page_location: 'https://x.cc/?q=ana@example.com' }).page_location, 'https://x.cc/?q=[email]', 'email tapado')
assert.equal(sanitizeParams({ id_token: 'abc' }).id_token, undefined, 'clave bloqueada')

console.log('analytics-sanitize.test OK')
