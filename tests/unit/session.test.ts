/**
 * El servidor lee la sesión en las páginas, no sólo en la API.
 *
 * Desde julio hasta el 24-12-2026 la leía sólo en `/api/*`: recargar una página o abrir la app instalada
 * mandaba a `/login` a quien ya había iniciado sesión.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { idTokenError, sessionEnded, sessionRefused, sessionUid, usesSession } from '../../app/server/utils/session'
import { requireUser } from '../../app/server/utils/auth'
import { renderVerifyEmail } from '../../src/emails/templates'

for (const url of ['/', '/app', '/app/alertas?x=1', '/en/app', '/login?redirect=/app', '/contracts/adjudicacion-123', '/suppliers/X%2FCHECHE-116.346.864', '/api/auth/me']) {
  assert.ok(usesSession(url), `${url} lee la sesión`)
}
for (const url of ['/_nuxt/entry.abc.js', '/__sitemap__/pages.xml', '/robots.txt', '/sw.js', '/icon-192.png?v=2']) {
  assert.ok(!usesSession(url), `${url} no lee la sesión`)
}

// El HTML lleva los campos públicos, nunca el documento de la base (tiene el token de baja).
const plugin = readFileSync(join(__dirname, '../../app/plugins/auth.server.ts'), 'utf8')
assert.match(plugin, /context\?\.publicUser/)
assert.doesNotMatch(plugin, /context\?\.user\b/)

// Estas páginas piden sus datos desde el navegador: el HTML no lleva las alertas ni los avisos de nadie.
for (const page of ['index', 'alertas', 'calendario', 'cuenta', 'notificaciones']) {
  const code = readFileSync(join(__dirname, `../../app/pages/app/${page}.vue`), 'utf8')
  const fetches = code.match(/await use(?:Fetch|AsyncData)[^\n]*/g) ?? []
  assert.ok(fetches.length > 0 && fetches.every(line => line.includes('server: false')), `${page} pide sus datos desde el navegador`)
}

const es = renderVerifyEmail({ verifyUrl: 'https://x.test/auth/verify?token=a&b="', appBaseUrl: 'https://x.test' })
assert.match(es.subject, /Confirmá tu correo/)
assert.match(es.html, /href="https:\/\/x\.test\/auth\/verify\?token=a&amp;b=&quot;"/)
assert.doesNotMatch(es.html, /undefined|unsubscribe/)
assert.match(renderVerifyEmail({ verifyUrl: 'https://x.test', appBaseUrl: 'https://x.test', locale: 'en' }).subject, /Confirm your email/)

type Answer = { uid: string } | { code: string } | 'nunca'
/** Un Firebase falso: una respuesta para la confirmación por red y otra para la firma sola. */
function firebase(online: Answer, signature: Answer = { uid: 'ana' }) {
  const calls: boolean[] = []
  const verifySessionCookie = (_cookie: string, checkRevoked = false) => {
    calls.push(checkRevoked)
    const answer = checkRevoked ? online : signature
    if (answer === 'nunca') return new Promise<never>(() => {})
    return 'code' in answer ? Promise.reject(Object.assign(new Error(answer.code), answer)) : Promise.resolve(answer)
  }
  return { calls, auth: { verifySessionCookie } as unknown as Parameters<typeof sessionUid>[2] }
}

async function main() {
  // Una respuesta sirve para la página y todos sus subpedidos. Una escritura vuelve a preguntar.
  const up = firebase({ uid: 'ana' })
  for (let i = 0; i < 4; i++) assert.equal(await sessionUid('viva', 'read', up.auth), 'ana')
  assert.deepEqual(up.calls, [true])
  await sessionUid('viva', 'write', up.auth)
  assert.deepEqual(up.calls, [true, true])

  // Una sesión terminada no se rescata con la firma, que sigue siendo válida.
  for (const code of ['auth/session-cookie-revoked', 'auth/session-cookie-expired', 'auth/user-disabled', 'auth/user-not-found']) {
    const ended = firebase({ code })
    await assert.rejects(sessionUid(`fin-${code}`, 'read', ended.auth), new RegExp(code))
    assert.deepEqual(ended.calls, [true], `${code} no prueba la firma`)
    assert.ok(sessionEnded({ code }))
  }
  // Una sesión revocada deja de escribir aunque una lectura la haya aceptado recién.
  await assert.rejects(sessionUid('viva', 'write', firebase({ code: 'auth/session-cookie-revoked' }).auth))
  await assert.rejects(sessionUid('viva', 'read', firebase({ code: 'auth/session-cookie-revoked' }).auth), 'la escritura rechazada borra lo recordado')

  // Firebase caído o lento: la lectura sigue con la firma y no vuelve a esperar. La escritura no pasa.
  for (const [name, online] of [['caido', { code: 'app/network-error' }], ['lento', 'nunca']] as const) {
    const down = firebase(online)
    const start = Date.now()
    assert.equal(await sessionUid(name, 'read', down.auth), 'ana')
    assert.equal(await sessionUid(name, 'read', down.auth), 'ana')
    assert.deepEqual(down.calls, [true, false], `${name}: el segundo pedido usa la respuesta anterior`)
    assert.ok(Date.now() - start < 3500, `${name}: tardó ${Date.now() - start} ms`)
  }
  assert.ok(!sessionEnded({ code: 'app/network-error' }) && !sessionEnded(new Error('x')) && !sessionEnded(null))
  await assert.rejects(sessionUid('caido', 'write', firebase({ code: 'app/network-error' }).auth))
  // Una firma falsa no entra, conteste Firebase o no.
  await assert.rejects(sessionUid('falsa', 'read', firebase({ code: 'auth/argument-error' }, { code: 'auth/argument-error' }).auth))
  // Una falla nuestra no cierra la sesión de nadie: con un 401 el navegador manda a `/login`.
  assert.ok(sessionRefused({ code: 'auth/argument-error', message: 'Firebase session cookie has invalid signature.' }))
  assert.ok(sessionRefused({ code: 'auth/session-cookie-revoked' }))
  for (const failure of [
    { code: 'auth/argument-error', message: 'Error fetching public keys for Google certs: x' },
    { code: 'auth/argument-error', message: 'Error while making request: getaddrinfo ENOTFOUND' },
    { code: 'app/network-error' }, new Error('Firebase no contesta'), new Error('Server selection timed out'), null,
  ]) assert.ok(!sessionRefused(failure), JSON.stringify(failure))
  // Un texto que no es un token de Firebase es un pedido inválido, no una caída nuestra (GASTOS-GUB-V).
  const decode = 'Decoding Firebase ID token failed. Make sure you passed the entire string JWT which represents an ID token.'
  assert.equal(idTokenError({ code: 'auth/argument-error', message: decode }).statusCode, 401)
  assert.equal(idTokenError({ code: 'auth/id-token-expired' }).statusCode, 401)
  assert.equal(idTokenError({ code: 'auth/argument-error', message: 'Error fetching public keys for Google certs: x' }).statusCode, 503)
  assert.equal(idTokenError({ code: 'app/network-error' }).statusCode, 503)
  // Con el servidor en otro proyecto, todo token bueno falla: es una falla nuestra y Sentry la tiene que ver.
  const audience = { code: 'auth/argument-error', message: 'Firebase ID token has incorrect "aud" (audience) claim.' }
  const mismatch = idTokenError(audience, { web: 'uno', admin: 'otro' })
  assert.equal(mismatch.statusCode, 503)
  assert.equal(mismatch.cause, audience)
  assert.equal(idTokenError(audience, { web: 'uno', admin: 'uno' }).statusCode, 401)
  assert.equal(idTokenError(audience, { web: '', admin: 'uno' }).statusCode, 401)
  const asks = (context: object) => () => requireUser({ context } as Parameters<typeof requireUser>[0])
  assert.throws(asks({ user: null }), { statusCode: 401 })
  assert.throws(asks({ user: null, sessionUnknown: true }), { statusCode: 503 })

  // Las claves de Google tampoco llegan: se atiende como anónimo y no se queda esperando.
  await assert.rejects(sessionUid('sin-red', 'read', firebase('nunca', 'nunca').auth), /no contesta/)

  console.log('session: ok')
  process.exit(0)
}
void main()
