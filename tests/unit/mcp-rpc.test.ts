// El protocolo de `/api/mcp` y el recorte de las respuestas.
// Run: npx tsx tests/unit/mcp-rpc.test.ts
import assert from 'node:assert/strict'
import { handleRpc, PROTOCOL_VERSIONS, type RpcContext } from '../../app/server/utils/mcp-rpc'
import { pagePath, shapeResult } from '../../packages/mcp/src/shape'

const asked: { path: string, params?: Record<string, unknown> | undefined }[] = []
const context: RpcContext = {
  api: {
    get: async (path, params) => {
      asked.push({ path, params })
      if (path.endsWith('/roto')) throw new Error('HTTP 404 on /api/contracts/roto: not found')
      return { success: true, data: { supplierId: 'R/210002980010', name: 'X' } }
    },
    post: async () => ({ success: true }),
  },
  site: 'https://sitio.example',
  signedIn: false,
  canWrite: false,
}
const call = (method: string, params?: unknown, id: unknown = 1, extra: Partial<RpcContext> = {}) =>
  handleRpc({ jsonrpc: '2.0', id, method, params }, { ...context, ...extra }) as Promise<any>

async function main() {
  const hello = await call('initialize', { protocolVersion: '2025-06-18' })
  assert.equal(hello.result.protocolVersion, '2025-06-18')
  assert.match(hello.result.instructions, /Uruguay/)
  assert.equal((await call('initialize', { protocolVersion: '2099-01-01' })).result.protocolVersion, PROTOCOL_VERSIONS[0])
  assert.deepEqual((await call('ping')).result, {})
  assert.equal((await call('resources/list')).error.code, -32601)
  assert.equal(await handleRpc({ jsonrpc: '2.0', method: 'notifications/initialized' }, context), null)
  assert.equal(((await handleRpc('hola', context)) as any).error.code, -32600)
  assert.equal(((await handleRpc(null, context)) as any).error.code, -32600)
  assert.equal(((await handleRpc([], context)) as any).error.code, -32600)
  assert.equal(((await handleRpc(Array.from({ length: 50 }, () => ({})), context)) as any).error.code, -32600)

  // Cada quien ve lo que puede usar.
  const names = async (extra: Partial<RpcContext>) => (await call('tools/list', {}, 1, extra)).result.tools.map((t: any) => t.name)
  const anonymous = await names({})
  assert.ok(anonymous.includes('contract_stats') && !anonymous.includes('list_my_watches') && !anonymous.includes('create_watch'))
  const session = await names({ signedIn: true })
  assert.ok(session.includes('list_my_watches') && !session.includes('create_watch'), 'la sesión del navegador no escribe')
  assert.ok((await names({ signedIn: true, canWrite: true })).includes('create_watch'))
  const refused = await call('tools/call', { name: 'create_watch', arguments: { name: 'x' } }, 1, { signedIn: true })
  assert.equal(refused.result.isError, true)

  // Una herramienta contesta con la página del sitio.
  const supplier = await call('tools/call', { name: 'get_supplier', arguments: { id: 'R/210002980010' } })
  assert.equal(asked.at(-1)!.path, '/api/suppliers/R%2F210002980010')
  assert.equal(JSON.parse(supplier.result.content[0].text).pageUrl, 'https://sitio.example/suppliers/210002980010')

  // Una falla es un resultado que el modelo lee, no un error del protocolo.
  const broken = await call('tools/call', { name: 'get_contract', arguments: { id: 'roto' } })
  assert.equal(broken.result.isError, true)
  assert.match(broken.result.content[0].text, /404/)
  assert.match((await call('tools/call', { name: 'get_contract', arguments: null })).result.content[0].text, /needs the argument "id"/)
  assert.match((await call('tools/call', { name: 'nada' })).result.content[0].text, /Unknown tool/)

  // El recorte: JSON válido, dentro del tope, y dice cuánto falta.
  const big = { success: true, data: { rows: Array.from({ length: 500 }, (_, i) => ({ _id: `m${i}`, __v: 0, total: i / 3, note: 'x'.repeat(900), tags: [], members: Array.from({ length: 40 }, (_, j) => ({ j, text: 'y'.repeat(60) })) })) } }
  for (const maxChars of [3_000, 8_000, 24_000]) {
    const json = shapeResult(big, { maxChars })
    assert.ok(json.length <= maxChars, `${json.length} > ${maxChars}`)
    const { rows } = JSON.parse(json)
    assert.match(rows.at(-1), /more of 500 not shown/)
    assert.equal(rows[0].id, 'm0', 'el _id queda como id si no hay otro')
    assert.ok(!('__v' in rows[0]) && !('tags' in rows[0]))
  }
  assert.equal(shapeResult({ success: true, data: [] }), '[]')
  assert.equal(shapeResult(null), 'null')
  assert.equal(shapeResult({ success: true, data: { n: 1234.5678, tiny: 0.00012345 } }), '{"n":1234.57,"tiny":0.0001234}')
  assert.ok(shapeResult({ a: 'z'.repeat(200_000) }, { maxChars: 2_000 }).length <= 2_000)
  assert.equal(shapeResult({ es: { t: 'hola' }, en: { t: 'hi' }, labelEs: 'a', labelEn: 'b' }), '{"es":{"t":"hola"},"labelEs":"a"}')

  assert.equal(pagePath({ slug: 'a b' }, '/api/casos'), '/investigaciones/casos/a%20b')
  assert.equal(pagePath({ slug: 'x' }, '/api/analytics/topics/genero'), undefined)
  assert.equal(pagePath({ compraId: 'i1', tenderPeriod: {} }), '/llamados/i1')
  assert.equal(pagePath({ id: 'adjudicacion-1', ocid: 'o', buyer: {} }), '/contracts/adjudicacion-1')
  assert.equal(pagePath({ buyerId: '3-33', name: 'x' }), '/buyers/3-33')
  assert.equal(pagePath({ supplierId: 'EXT/1' }), '/suppliers/EXT%2F1')

  console.log('mcp-rpc: ok')
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
