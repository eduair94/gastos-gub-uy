/**
 * Abrir un enlace de un correo NUNCA cambia nada.
 *
 * Los antivirus de correo abren cada enlace antes que la persona. El 24-12-2026 el `GET` de baja
 * escribía, y «Pasate al resumen semanal» terminaba en una página que daba de baja al cargar.
 *
 * Run: npx tsx tests/unit/email-link.test.ts
 */
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import frequency from '../../app/server/api/newsletter/frequency.get'
import newsletter from '../../app/server/api/newsletter/unsubscribe.get'
import alerts from '../../app/server/api/unsubscribe.get'
import campaign from '../../app/server/api/campaign/unsubscribe.get'
import { renderDailyMail } from '../../shared/newsletter/daily'

const ROOT = join(__dirname, '../..')
type Router = { get: (path: string, handler: unknown) => Router }
const h3 = createRequire(join(ROOT, 'app', 'package.json'))('h3') as {
  createApp: () => { use: (handler: unknown) => unknown }
  createRouter: () => Router
  toNodeListener: (app: unknown) => Parameters<typeof createServer>[1]
}

async function main() {
  const router = h3.createRouter()
  router.get('/frequency', frequency).get('/newsletter', newsletter).get('/alerts', alerts).get('/campaign', campaign)
  const app = h3.createApp()
  app.use(router)
  const server = createServer(h3.toNodeListener(app)).listen(0, '127.0.0.1')
  await new Promise(resolve => server.once('listening', resolve))
  const open = (path: string) => fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`, { redirect: 'manual' })

  try {
    // Sin base conectada: un `GET` que escribiera quedaría colgado o daría 500.
    assert.equal((await open('/alerts?token=a%26b')).headers.get('location'), '/unsubscribe?token=a%26b')
    assert.equal((await open('/newsletter?token=x')).headers.get('location'), '/newsletter/unsubscribe?token=x')
    assert.equal((await open('/frequency?token=x&to=weekly')).headers.get('location'), '/newsletter/unsubscribe?token=x&frequency=weekly')
    assert.equal((await open('/frequency?token=x&to=daily')).status, 400)

    const page = await (await open('/campaign?token=%22%3E%3Cscript%3E')).text()
    assert.match(page, /<form method="post"/, 'la baja de campaña pide confirmar')
    assert.doesNotMatch(page, /"><script>/, 'el token no abre una etiqueta')
  }
  finally {
    server.close()
  }

  // Ningún handler de lectura de estas rutas vuelve a tocar la base.
  for (const dir of ['app/server/api', 'app/server/api/newsletter', 'app/server/api/campaign']) {
    for (const file of readdirSync(join(ROOT, dir)).filter(f => /^(unsubscribe|frequency)\.get\.ts$/.test(f))) {
      assert.doesNotMatch(readFileSync(join(ROOT, dir, file), 'utf8'), /update(One|Many)|resolveUnsubscribe/, `${dir}/${file} escribe con GET`)
    }
  }

  // Las páginas confirman con un botón: nada sale al montar.
  for (const file of ['app/pages/unsubscribe.vue', 'app/pages/newsletter/unsubscribe.vue']) {
    const source = readFileSync(join(ROOT, file), 'utf8')
    assert.match(source, /useEmailLink\(/, file)
    assert.match(source, /@click="confirm"/, file)
    assert.doesNotMatch(source, /onMounted\([^]*?\$fetch/, `${file} actúa al cargar`)
  }

  const mail = renderDailyMail(
    { title: 'T', excerpt: 'E', slug: 's', dayKey: '2026-12-24', periodStart: new Date('2026-12-24T12:00:00Z'), notes: [], topExpenses: [], newAnomalies: [], eligibleExpenseCount: 0, totalAmountUyu: 0 },
    { appBaseUrl: 'https://x.test', unsubscribeToken: 'tok' },
  )
  assert.ok(mail.text.includes('https://x.test/newsletter/unsubscribe?token=tok&frequency=weekly'))
  console.log('email-link: ok')
}

void main().catch((error) => {
  console.error(error)
  process.exit(1)
})
