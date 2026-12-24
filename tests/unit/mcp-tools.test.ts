// Cada argumento que ofrece el servidor MCP existe en la API que llama. Un nombre equivocado no
// da error: la API lo ignora o filtra por otra cosa, y el modelo recibe cero resultados.
// Run: npx tsx tests/unit/mcp-tools.test.ts
import assert from 'node:assert/strict'
import { openApiDocument } from '../../app/server/utils/openapi'
import { missingArgument, tools } from '../../packages/mcp/src/tools'

const paths = openApiDocument.paths as Record<string, any>
const components = (openApiDocument as any).components?.parameters ?? {}

/** `/api/x/abc` → la ruta documentada, sea literal o con `{param}`. */
function documented(path: string): string | undefined {
  return paths[path] ? path : Object.keys(paths).find(p => new RegExp(`^${p.replace(/\{[^}]+\}/g, '[^/]+')}$`).test(path))
}

async function main() {
  for (const tool of tools) {
    const args = Object.fromEntries(Object.keys(tool.inputSchema.properties).map(name => [name, 'x']))
    const calls: { method: string, path: string, sent: string[] }[] = []
    const record = (method: string) => async (path: string, sent?: Record<string, unknown>) => {
      calls.push({ method, path, sent: Object.keys(sent ?? {}) })
    }
    await tool.run({ get: record('get'), post: record('post') } as any, args)

    const call = calls[0]!
    const route = documented(call.path)
    assert.ok(route, `${tool.name}: ${call.path} no está en el openapi`)
    const operation = paths[route][call.method]
    assert.ok(operation, `${tool.name}: ${call.method} ${route} no está en el openapi`)
    if (call.method !== 'get') continue
    const known = (operation.parameters ?? []).map((p: any) => (p.$ref ? components[p.$ref.split('/').pop()] : p)?.name)
    for (const name of call.sent) assert.ok(known.includes(name), `${tool.name}: ${route} no documenta «${name}»`)
  }

  const contracts = tools.find(t => t.name === 'list_contracts')!
  assert.ok('buyerIds' in contracts.inputSchema.properties, 'se puede filtrar por el id que devuelven las otras herramientas')

  const tender = tools.find(t => t.name === 'get_tender')!
  assert.equal(missingArgument(tender, {}), 'compraId')
  assert.equal(missingArgument(tender, { compraId: '1395803' }), undefined)

  console.log(`mcp-tools: ok (${tools.length} herramientas)`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
