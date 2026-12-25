/** Corré con: npx tsx tests/unit/newsletter-model.test.ts */
import assert from 'node:assert/strict'
import { knownModel, providerOf } from '../../shared/utils/newsletter-model'

assert.equal(providerOf('claude:sonnet'), 'claude')
assert.equal(providerOf('groq:llama-3.3-70b'), 'groq')
assert.equal(providerOf('gemini-2.5-flash'), 'gemini')

const model = 'gemini-2.5-flash'
assert.equal(knownModel({ model, generatedAt: '2026-08-10T12:00:00Z' }), model)
assert.equal(knownModel({ model, generatedAt: '2026-12-21T12:16:03Z' }), null, 'guardó el modelo pedido, no el que respondió')
assert.equal(knownModel({ model: 'claude:sonnet', generatedAt: '2026-12-28T12:15:00Z' }), 'claude:sonnet')
assert.equal(knownModel(null), null)

console.log('newsletter-model: ok')
