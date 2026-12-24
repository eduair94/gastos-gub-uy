// La API pública se puede leer desde el navegador de otro sitio, y sólo leer.
// Run: npx tsx tests/unit/api-cors.test.ts
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import cors from '../../app/server/middleware/0.cors'

// h3 vive en app/node_modules. La raíz no lo tiene, así que el tipo va escrito acá.
const h3 = createRequire(join(process.cwd(), 'app', 'package.json'))('h3') as {
  createApp: () => { use: (...args: unknown[]) => unknown }
  eventHandler: (handler: () => string) => unknown
  toNodeListener: (app: unknown) => Parameters<typeof createServer>[1]
}

async function main() {
  const app = h3.createApp()
  app.use(cors)
  app.use(h3.eventHandler(() => 'ok'))
  const server = createServer(h3.toNodeListener(app))
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const ask = (method: string, path: string) =>
    fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`, { method, headers: { origin: 'https://ejemplo.uy' } })

  try {
    const read = await ask('GET', '/api/contracts')
    assert.equal(read.headers.get('access-control-allow-origin'), '*')
    assert.equal(read.headers.get('access-control-allow-credentials'), null, 'nunca con cookies')
    assert.equal(await read.text(), 'ok')

    const preflight = await ask('OPTIONS', '/api/contracts')
    assert.equal(preflight.status, 204)
    assert.match(preflight.headers.get('access-control-allow-headers') ?? '', /x-api-key/)
    assert.doesNotMatch(preflight.headers.get('access-control-allow-methods') ?? '', /POST|PUT|PATCH|DELETE/)

    assert.equal((await ask('POST', '/api/watches')).headers.get('access-control-allow-origin'), null)
    assert.equal((await ask('GET', '/contracts')).headers.get('access-control-allow-origin'), null)
  }
  finally {
    server.close()
  }
  console.log('api-cors: ok')
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
