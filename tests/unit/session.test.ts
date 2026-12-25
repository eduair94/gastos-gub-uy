/**
 * El servidor lee la sesión en las páginas, no sólo en la API.
 *
 * Desde julio hasta el 25-12-2026 la leía sólo en `/api/*`: recargar una página o abrir la app instalada
 * mandaba a `/login` a quien ya había iniciado sesión.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { usesSession } from '../../app/server/utils/session'
import { renderVerifyEmail } from '../../src/emails/templates'

for (const url of ['/', '/app', '/app/alertas?x=1', '/en/app', '/login?redirect=/app', '/contracts/adjudicacion-123', '/api/auth/me']) {
  assert.ok(usesSession(url), `${url} lee la sesión`)
}
for (const url of ['/_nuxt/entry.abc.js', '/__sitemap__/pages.xml', '/robots.txt', '/sw.js', '/icon-192.png?v=2']) {
  assert.ok(!usesSession(url), `${url} no lee la sesión`)
}

// El HTML lleva los campos públicos, nunca el documento de la base (tiene el token de baja).
const plugin = readFileSync(join(__dirname, '../../app/plugins/auth.server.ts'), 'utf8')
assert.match(plugin, /context\?\.publicUser/)
assert.doesNotMatch(plugin, /context\?\.user\b/)

// La API responde a la cookie, y un pedido propio del servidor no la lleva: estas páginas piden desde el navegador.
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

console.log('session: ok')
process.exit(0)
