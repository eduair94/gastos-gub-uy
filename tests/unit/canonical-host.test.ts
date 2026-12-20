/**
 * El alias `conlatuya.checkleaked.com` redirige al .cc con 301, mismo camino y consulta, y ningún
 * otro host se toca. La prueba arma el middleware en un servidor h3 real, como en producción.
 */
import assert from 'node:assert/strict'
import { createServer, request } from 'node:http'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { aliasRedirectStatus, aliasRedirectUrl, hostName } from '../../app/server/utils/canonical-host'
import canonicalHost from '../../app/server/middleware/0.canonicalHost'

const appRequire = createRequire(join(process.cwd(), 'app', 'package.json'))
const h3 = appRequire('h3') as {
  createApp: () => { use: (...args: unknown[]) => unknown }
  eventHandler: (handler: () => string) => unknown
  toNodeListener: (app: unknown) => Parameters<typeof createServer>[1]
}

// Funciones puras.
assert.equal(hostName('Conlatuya.Checkleaked.COM:443'), 'conlatuya.checkleaked.com')
assert.equal(hostName('conlatuya.checkleaked.com.'), 'conlatuya.checkleaked.com')
assert.equal(hostName(undefined), '')
assert.equal(aliasRedirectUrl('conlatuya.checkleaked.com', '/contracts?x=1'), 'https://conlatuya.checkleaked.cc/contracts?x=1')
assert.equal(aliasRedirectUrl('conlatuya.checkleaked.com', '/'), 'https://conlatuya.checkleaked.cc/')
assert.equal(aliasRedirectUrl('conlatuya.checkleaked.com', ''), 'https://conlatuya.checkleaked.cc/')
// Un camino con doble barra sigue cayendo en el .cc: no es una redirección abierta.
assert.equal(aliasRedirectUrl('conlatuya.checkleaked.com', '//evil.example/x'), 'https://conlatuya.checkleaked.cc//evil.example/x')
for (const host of ['conlatuya.checkleaked.cc', 'localhost:3600', '127.0.0.1:3600', 'preview.conlatuya.checkleaked.cc', 'checkleaked.com', '', undefined]) {
  assert.equal(aliasRedirectUrl(host, '/contracts'), null, `${String(host)} no se redirige`)
}
assert.equal(aliasRedirectStatus('GET'), 301)
assert.equal(aliasRedirectStatus('head'), 301)
assert.equal(aliasRedirectStatus('POST'), 308)

async function main(): Promise<void> {
  const app = h3.createApp()
  app.use(canonicalHost)
  app.use('/', h3.eventHandler(() => 'pagina'))
  const server = createServer(h3.toNodeListener(app))
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as { port: number }
  // `fetch` reescribe el Host con el de la URL: hace falta node:http para mandar otro.
  const get = (path: string, host?: string, method = 'GET', extra: Record<string, string> = {}) =>
    new Promise<{ status: number, location?: string, body: string }>((resolve, reject) => {
      const req = request({ host: '127.0.0.1', port, path, method, headers: { ...(host ? { host } : {}), ...extra } }, (res) => {
        let body = ''
        res.setEncoding('utf8')
        res.on('data', (c: string) => { body += c })
        res.on('end', () => resolve({ status: res.statusCode || 0, location: res.headers.location, body }))
      })
      req.on('error', reject)
      req.end()
    })

  try {
    const alias = await get('/contracts?x=1&buyer=Intendencia%20de%20Montevideo', 'conlatuya.checkleaked.com')
    assert.equal(alias.status, 301)
    assert.equal(alias.location, 'https://conlatuya.checkleaked.cc/contracts?x=1&buyer=Intendencia%20de%20Montevideo')

    const api = await get('/api/health', 'conlatuya.checkleaked.com')
    assert.equal(api.status, 301)
    assert.equal(api.location, 'https://conlatuya.checkleaked.cc/api/health')

    const post = await get('/api/auth/session', 'conlatuya.checkleaked.com', 'POST')
    assert.equal(post.status, 308)

    // El canónico, el chequeo de salud por 127.0.0.1 y un X-Forwarded-Host falso pasan de largo.
    const cc = await get('/contracts?x=1', 'conlatuya.checkleaked.cc')
    assert.equal(cc.status, 200)
    assert.equal(cc.body, 'pagina')
    assert.equal((await get('/api/contracts?limit=1')).status, 200)
    const spoof = await get('/contracts', 'conlatuya.checkleaked.cc', 'GET', { 'x-forwarded-host': 'conlatuya.checkleaked.com' })
    assert.equal(spoof.status, 200, 'X-Forwarded-Host no decide nada')
  } finally {
    server.close()
  }
}

main().then(() => console.log('canonical-host.test OK'), (err) => {
  console.error(err)
  process.exit(1)
})
