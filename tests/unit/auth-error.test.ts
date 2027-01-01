import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { authError, linkErrorCode, resetError } from '../../app/utils/auth-error'
import { safeRedirect } from '../../app/utils/safe-redirect'

const locale = (code: string) => JSON.parse(readFileSync(resolve(__dirname, `../../app/i18n/locales/${code}.json`), 'utf8'))
const reader = (messages: Record<string, unknown>) => (key: string) =>
  key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], messages) as string

const CODES = [
  'auth/invalid-credential', 'auth/invalid-login-credentials', 'auth/wrong-password', 'auth/user-not-found',
  'auth/invalid-email', 'auth/missing-email', 'auth/missing-password', 'auth/weak-password',
  'auth/email-already-in-use', 'auth/too-many-requests', 'auth/network-request-failed', 'auth/popup-blocked',
  'auth/operation-not-supported-in-this-environment', 'auth/web-storage-unsupported',
]

for (const code of ['es', 'en']) {
  const t = reader(locale(code))
  const generic = t('auth.genericError')
  assert.equal(typeof generic, 'string', `${code}: hay mensaje genérico`)
  for (const c of CODES) {
    const message = authError({ code: c }, t)
    assert.equal(typeof message, 'string', `${code}: ${c} tiene traducción`)
    assert.notEqual(message, generic, `${code}: ${c} dice algo más que el genérico`)
  }
  assert.equal(authError({ code: 'auth/algo-nuevo' }, t), generic, `${code}: código desconocido → genérico`)
}

const t = (key: string) => key
// El mensaje no puede revelar si el email tiene cuenta.
assert.equal(authError({ code: 'auth/user-not-found' }, t), authError({ code: 'auth/wrong-password' }, t), 'mismo mensaje')
// Cerrar la ventana de Google no es un error.
assert.equal(authError({ code: 'auth/popup-closed-by-user' }, t), '', 'ventana cerrada → nada')
// El mensaje del servidor gana.
assert.equal(authError({ data: { statusMessage: 'Cuenta deshabilitada' } }, t), 'Cuenta deshabilitada', 'mensaje del servidor')

// Contraseña nueva: el email vacío y la falta de conexión se dicen; que no haya cuenta, no.
assert.equal(resetError({ code: 'auth/missing-email' }, t), 'auth.errors.email', 'email vacío')
assert.equal(resetError({ code: 'auth/network-request-failed' }, t), 'auth.errors.network', 'sin conexión')
assert.equal(resetError({ code: 'auth/user-not-found' }, t), null, 'no revela que no hay cuenta')
assert.equal(resetError({ code: 'auth/user-disabled' }, t), null, 'no revela que la cuenta existe')

assert.equal(safeRedirect('/app/alertas?new=1', '/app'), '/app/alertas?new=1', 'ruta del sitio')
assert.equal(safeRedirect('/', '/app'), '/', 'portada')
for (const bad of ['//otro.com', '/\\otro.com', 'https://otro.com', 'javascript:alert(1)', '', undefined, null, ['/a']]) {
  assert.equal(safeRedirect(bad, '/app'), '/app', `rechaza ${String(bad)}`)
}

// Un tope o un correo mal escrito se dicen. Una falla del servidor pasa a Firebase.
assert.equal(linkErrorCode(429), 'auth/too-many-requests')
assert.equal(linkErrorCode(400), 'auth/invalid-email')
for (const status of [0, 403, 500, 502, 503]) assert.equal(linkErrorCode(status), null, `${status} → Firebase`)

console.log('auth-error.test OK')
