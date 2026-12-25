/** «Mi cuenta» guarda sólo lo que la persona cambió. Hasta el 24-12-2026 mandaba el formulario entero. */
import assert from 'node:assert/strict'
import { changedKeys } from '../../app/utils/changed-keys'

const saved = { locale: 'es', newsletterSubscribed: true, channels: { email: true, inapp: true } }

assert.deepEqual(changedKeys(null, { ...saved, newsletterSubscribed: false }), [], 'sin datos del servidor no hay nada para guardar')
assert.deepEqual(changedKeys(saved, structuredClone(saved)), [])
assert.deepEqual(changedKeys(saved, { ...saved, locale: 'en' }), ['locale'], 'cambiar el idioma no toca el boletín')
assert.deepEqual(changedKeys(saved, { ...saved, channels: { email: false, inapp: true } }), ['channels'])

console.log('changed-keys: ok')
