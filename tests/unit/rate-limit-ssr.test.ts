/**
 * El limitador de `/api/*` no cuenta los subpedidos del render SSR.
 *
 * La prueba arma el mismo camino que usa Nitro en producción. Un pedido de afuera entra por un
 * servidor HTTP real. Un subpedido del render entra por `fetchNodeRequestHandler` de
 * `node-mock-http`, que es lo que llama el `localFetch` de Nitro. Los dos llevan
 * `cf-connecting-ip`, igual que en producción.
 */
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { Socket } from 'node:net'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { isInProcessRequest, MCP_READ_HEADER } from '../../app/server/utils/request-origin'
import rateLimit from '../../app/server/middleware/rateLimit'

const appRequire = createRequire(join(process.cwd(), 'app', 'package.json'))
// h3 vive en app/node_modules. La raíz no lo tiene, así que el tipo va escrito acá.
const h3 = appRequire('h3') as {
  createApp: () => { use: (...args: unknown[]) => unknown }
  eventHandler: (handler: () => string) => unknown
  toNodeListener: (app: unknown) => Parameters<typeof createServer>[1]
}
const { fetchNodeRequestHandler, IncomingMessage } = appRequire('node-mock-http') as {
  fetchNodeRequestHandler: (h: unknown, url: string, init?: { headers?: Record<string, string> }) => Promise<Response>
  IncomingMessage: new () => { socket: unknown }
}

// El detector exige las dos señales del pedido de node-mock-http. Ante la duda, el pedido es de afuera.
assert.equal(isInProcessRequest(new IncomingMessage()), true, 'pedido de node-mock-http → interno')
assert.equal(isInProcessRequest({ socket: new Socket() }), false, 'socket real → de afuera')
assert.equal(isInProcessRequest({ socket: {} }), false, 'sin __unenv__ → de afuera')
assert.equal(isInProcessRequest(Object.assign(new IncomingMessage(), { socket: new Socket() })), false, '__unenv__ con socket real → de afuera')
assert.equal(isInProcessRequest(undefined), false, 'sin pedido → de afuera')

const app = h3.createApp()
app.use(rateLimit)
for (const path of ['/api/ping', '/api/search', '/api/mcp']) app.use(path, h3.eventHandler(() => 'ok'))
const listener = h3.toNodeListener(app)

async function main(): Promise<void> {
  const internalCall = async (headers: Record<string, string>): Promise<number> =>
    (await fetchNodeRequestHandler(listener, '/api/ping', { headers })).status

  // 1. Subpedidos del render con la IP del visitante: pasan 300 por minuto, no 60.
  //    Con el código anterior el subpedido 61 ya daba 429.
  const warnings: string[] = []
  const warn = console.warn
  console.warn = (line: string) => { warnings.push(line) }
  const internal: number[] = []
  const crawler = { 'cf-connecting-ip': '203.0.113.7', 'user-agent': 'Googlebot/2.1' }
  for (let i = 0; i < 303; i++) internal.push(await internalCall(crawler))
  console.warn = warn
  const firstBlocked = internal.findIndex(s => s !== 200)
  assert.equal(firstBlocked, 300, `el primer subpedido limitado es el ${firstBlocked + 1}, no el 301`)
  assert.equal(internal[300], 429, 'el subpedido 301 da 429')

  // Los tres rechazos dejan una sola línea, con el agente y sin la IP entera.
  assert.equal(warnings.length, 1, 'un aviso por cliente y por minuto')
  assert.match(warnings[0]!, /203\.0\.x\.x.*Googlebot/)

  // 1b. Un subpedido sin IP del visitante (un job del propio servidor) no tiene límite.
  for (let i = 0; i < 310; i++) assert.equal(await internalCall({}), 200, 'subpedido sin IP limitado')

  // 1c. Una lectura del servidor MCP gasta el cupo de su ruta, aunque nazca adentro del proceso.
  const allowed = async (path: string, headers: Record<string, string>): Promise<number> => {
    for (let i = 0; i < 100; i++) if ((await fetchNodeRequestHandler(listener, path, { headers })).status !== 200) return i
    return 100
  }
  const mcpReader = { 'cf-connecting-ip': '203.0.113.8', [MCP_READ_HEADER]: '1' }
  assert.equal(await allowed('/api/search', mcpReader), 30, 'búsquedas por MCP')
  assert.equal(await allowed('/api/ping', mcpReader), 60, 'lecturas por MCP')
  assert.equal(await allowed('/api/mcp', mcpReader), 60, 'mensajes MCP, aparte de las lecturas')

  // 2. Un pedido de afuera sigue limitado: el pedido 61 de la misma IP en un minuto da 429.
  const server = createServer(listener)
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as { port: number }
  const external: number[] = []
  let retryAfter: string | null = null
  for (let i = 0; i < 61; i++) {
    const res = await fetch(`http://127.0.0.1:${port}/api/ping`, { headers: { 'cf-connecting-ip': '198.51.100.9' } })
    external.push(res.status)
    retryAfter = res.headers.get('retry-after')
    await res.arrayBuffer()
  }
  server.close()
  assert.equal(external.slice(0, 60).every(s => s === 200), true, 'los primeros 60 pasan')
  assert.equal(external[60], 429, 'el 61 da 429')
  assert.equal(retryAfter, '60', 'el 429 dice cuánto esperar')
}

main().then(() => {
  console.log('rate-limit-ssr.test OK')
  // El middleware deja un setInterval de limpieza que no suelta el proceso.
  process.exit(0)
}, (err) => {
  console.error(err)
  process.exit(1)
})
