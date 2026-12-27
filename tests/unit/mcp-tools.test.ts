// Cada argumento que ofrece el servidor MCP existe en la API que llama. Un nombre equivocado no
// da error: la API lo ignora o filtra por otra cosa, y el modelo recibe cero resultados.
// Run: npx tsx tests/unit/mcp-tools.test.ts
import assert from 'node:assert/strict'
import { openApiDocument } from '../../app/server/utils/openapi'
import { apiReads, matchRead } from '../../packages/mcp/src/endpoints'
import { PUBLICATIONS, REPORTS } from '../../packages/mcp/src/reports'
import { missingArgument, readArguments, tools } from '../../packages/mcp/src/tools'

const paths = openApiDocument.paths as Record<string, any>
const components = (openApiDocument as any).components?.parameters ?? {}

interface Call { method: string, path: string, sent: string[] }

/** `/api/x/abc` → la ruta documentada, sea literal o con `{param}`. */
function documented(path: string): string | undefined {
  return paths[path] ? path : Object.keys(paths).find(p => new RegExp(`^${p.replace(/\{[^}]+\}/g, '[^/]+')}$`).test(path))
}

function check(name: string, call: Call) {
  const route = documented(call.path)
  assert.ok(route, `${name}: ${call.path} no está en el openapi`)
  const operation = paths[route][call.method]
  assert.ok(operation, `${name}: ${call.method} ${route} no está en el openapi`)
  if (call.method !== 'get') return
  const known = (operation.parameters ?? []).map((p: any) => (p.$ref ? components[p.$ref.split('/').pop()] : p)?.name)
  for (const param of call.sent) assert.ok(known.includes(param), `${name}: ${route} no documenta «${param}»`)
}

/** Corre la herramienta contra una API de mentira y devuelve lo que pidió. */
async function callsOf(name: string, args: Record<string, unknown>): Promise<Call[]> {
  const calls: Call[] = []
  const record = (method: string) => async (path: string, sent?: Record<string, unknown>) => {
    if (path === '/openapi.json') return openApiDocument
    calls.push({ method, path, sent: Object.keys(sent ?? {}) })
    return {}
  }
  await tools.find(t => t.name === name)!.run({ get: record('get'), post: record('post') }, args)
  return calls
}

async function main() {
  const failures: string[] = []
  const attempt = async (label: string, name: string, args: Record<string, unknown>) => {
    try {
      const calls = await callsOf(name, args)
      assert.equal(calls.length, 1, `${label}: una herramienta hace un pedido`)
      check(label, calls[0]!)
    }
    catch (error) {
      failures.push((error as Error).message)
    }
  }

  /** Las que eligen la dirección según un argumento se prueban opción por opción. */
  const byOption = new Set(['get_report', 'list_publications', 'get_publication', 'list_endpoints', 'call_endpoint'])
  for (const tool of tools) {
    assert.ok(tool.title && tool.description, `${tool.name} tiene título y descripción`)
    if (byOption.has(tool.name)) continue
    await attempt(tool.name, tool.name, Object.fromEntries(Object.keys(tool.inputSchema.properties).map(arg => [arg, 'x'])))
  }
  await attempt('get_spending_trend sin año', 'get_spending_trend', {})
  for (const [report, { params = [] }] of Object.entries(REPORTS)) {
    await attempt(`get_report ${report}`, 'get_report', { report, ...Object.fromEntries(params.map(p => [p, 'x'])) })
  }
  for (const [kind, { params }] of Object.entries(PUBLICATIONS)) {
    await attempt(`list_publications ${kind}`, 'list_publications', { kind, ...Object.fromEntries(params.map(p => [p, 'x'])) })
    await attempt(`get_publication ${kind}`, 'get_publication', { kind, id: 'x' })
  }
  assert.deepEqual(failures, [])
  assert.equal(new Set(tools.map(t => t.name)).size, tools.length, 'no hay nombres repetidos')

  // Un filtro que ese informe no tiene se avisa: la API lo ignoraría y el modelo citaría otra cosa.
  await assert.rejects(callsOf('get_report', { report: 'public_accounts', year: 2024 }), /does not accept year/)
  await assert.rejects(callsOf('get_report', { report: 'toString' }), /Unknown report/)

  // El acceso genérico llega a toda lectura pública y a ninguna otra.
  const reads = apiReads(openApiDocument)
  assert.ok(reads.length > 40, `sólo ${reads.length} lecturas`)
  assert.ok(!reads.some(r => /^\/api\/(watches|saved-calls|account|calendar|v1\/webhooks)|\/export$/.test(r.path)), 'ninguna lectura de cuenta')
  assert.equal(matchRead(openApiDocument, '/api/contracts/stats?year=2024').query.year, '2024')
  assert.equal(matchRead(openApiDocument, 'https://otro.example/api/buyers/3-33').path, '/api/buyers/3-33', 'un dominio ajeno se descarta')
  for (const path of ['/api/watches', '/api/account/api-keys', '/api/contacts/export', '/api/unsubscribe', '/app', '/api/buyers/../account/api-keys', '//api/contracts']) {
    assert.throws(() => matchRead(openApiDocument, path), /not a public read|Invalid URL/, path)
  }

  const contracts = tools.find(t => t.name === 'list_contracts')!
  assert.ok('buyerIds' in contracts.inputSchema.properties, 'se puede filtrar por el id que devuelven las otras herramientas')

  const tender = tools.find(t => t.name === 'get_tender')!
  assert.equal(missingArgument(tender, {}), 'compraId')
  assert.equal(missingArgument(tender, { compraId: '1395803' }), undefined)

  // Lo que acepta un informe o una publicación está en el esquema: si no, `readArguments` lo rechaza.
  for (const [name, defs] of [['get_report', REPORTS], ['list_publications', PUBLICATIONS]] as const) {
    const properties = tools.find(t => t.name === name)!.inputSchema.properties
    for (const [key, def] of Object.entries(defs)) for (const param of (def as { params?: readonly string[] }).params ?? []) assert.ok(param in properties, `${name} ${key}: ${param}`)
  }

  // Un filtro con otro nombre se corrige o se avisa: la API lo ignoraría y daría el total de todo.
  const stats = tools.find(t => t.name === 'contract_stats')!
  assert.deepEqual(readArguments(stats, { q: 'ambulancia', year: 2024 }), { input: { search: 'ambulancia', year: 2024 }, unknown: [] })
  assert.deepEqual(readArguments(stats, { buyer: 'ASSE', year: 2024 }).unknown, ['buyer'])
  assert.deepEqual(readArguments(tender, { compraId: '1', q: 'x' }).unknown, ['q'])

  console.log(`mcp-tools: ok (${tools.length} herramientas, ${reads.length} lecturas genéricas)`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
