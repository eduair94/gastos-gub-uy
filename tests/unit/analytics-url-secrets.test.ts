// El token de un correo nunca llega a Google Analytics.
// Run: npx tsx tests/unit/analytics-url-secrets.test.ts
import assert from 'node:assert/strict'
import { sanitizeParams } from '../../app/composables/useAnalytics'

const location = (url: string) => sanitizeParams({ page_location: url })?.page_location

assert.equal(location('https://x.uy/unsubscribe?token=abc123'), 'https://x.uy/unsubscribe?token=oculto')
assert.equal(location('https://x.uy/newsletter/unsubscribe?token=a%26b&frequency=weekly#z'), 'https://x.uy/newsletter/unsubscribe?token=oculto&frequency=weekly#z')
assert.equal(location('https://x.uy/a?b=1&oobCode=zz'), 'https://x.uy/a?b=1&oobCode=oculto')
assert.equal(location('https://x.uy/contracts?search=token&page=2'), 'https://x.uy/contracts?search=token&page=2', 'una búsqueda no es un secreto')
console.log('analytics-url-secrets: ok')
