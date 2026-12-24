// `HEAD` a la API y a los RSS responde lo mismo que `GET`, sin cuerpo. Antes daba 404.
// Run: npx tsx tests/unit/head-as-get.test.ts
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import headAsGet from '../../app/server/middleware/0.headAsGet'

// h3 vive en app/node_modules. La raíz no lo tiene, así que el tipo va escrito acá.
type Router = { get: (path: string, handler: unknown) => Router, post: (path: string, handler: unknown) => Router }
const h3 = createRequire(join(process.cwd(), 'app', 'package.json'))('h3') as {
  createApp: () => { use: (...args: unknown[]) => unknown }
  createRouter: () => Router
  eventHandler: (handler: () => string) => unknown
  toNodeListener: (app: unknown) => Parameters<typeof createServer>[1]
}

async function main() {
  const app = h3.createApp()
  const router = h3.createRouter()
  router.get('/api/contracts', h3.eventHandler(() => 'contratos'))
  router.get('/rss/anomalies.xml', h3.eventHandler(() => 'feed'))
  router.post('/api/watches', h3.eventHandler(() => 'escribe'))
  app.use(headAsGet)
  app.use(router)
  const server = createServer(h3.toNodeListener(app))
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const ask = (method: string, path: string) =>
    fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`, { method })

  try {
    for (const path of ['/api/contracts', '/rss/anomalies.xml']) {
      const head = await ask('HEAD', path)
      assert.equal(head.status, 200, path)
      assert.equal(await head.text(), '', 'sin cuerpo')
      assert.equal((await ask('GET', path)).status, 200)
    }
    assert.equal((await ask('HEAD', '/api/no-existe')).status, 404)
    assert.notEqual((await ask('HEAD', '/api/watches')).status, 200, 'nunca dispara una escritura')
  }
  finally {
    server.close()
  }
  console.log('head-as-get: ok')
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
