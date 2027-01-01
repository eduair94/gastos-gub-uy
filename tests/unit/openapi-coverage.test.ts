// Toda lectura de la API está en el OpenAPI o tiene escrito por qué no. El servidor MCP y quien
// integra conocen la API por ese documento: una ruta que falta ahí no existe para ellos.
// Run: npx tsx tests/unit/openapi-coverage.test.ts
import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { openApiDocument } from '../../app/server/utils/openapi'
import { readPaths } from '../../app/server/utils/openapi-reads'

interface Operation { operationId?: string, summary?: string, description?: string, parameters?: ReadonlyArray<{ name: string, in: string, required?: boolean }> }

const API_DIR = fileURLToPath(new URL('../../app/server/api', import.meta.url))

/** Las lecturas que no son para quien integra. La clave es la ruta; el valor, el motivo. */
const INTERNAL: Record<string, string> = {
  '/api/account/chats': 'las conversaciones de la persona, sólo con la sesión de la web',
  '/api/account/chats/{id}': 'una conversación, sólo con la sesión de la web',
  '/api/account/chats/images/{id}': 'una imagen de una conversación, sólo con la sesión de la web',
  '/api/auth/me': 'la sesión de la web',
  '/api/campaign/unsubscribe': 'enlace firmado de un correo',
  '/api/donations/options': 'los medios de pago que ofrece /apoyar: no son datos del sitio',
  '/api/info-requests/action': 'enlace firmado de un aviso al dueño',
  '/api/newsletter/frequency': 'enlace firmado de un correo',
  '/api/newsletter/unsubscribe': 'enlace firmado de un correo',
  '/api/notifications': 'la bandeja de avisos de la web',
  '/api/og.png': 'la imagen que muestran las redes al compartir',
  '/api/push/vapid-key': 'la clave de los avisos del navegador',
  '/api/site/reviews': 'las opiniones de Trustpilot que muestra la portada: no son datos del sitio',
  '/api/unsubscribe': 'enlace firmado de un correo',
}
/** Carpetas enteras: las fuentes del sitemap las lee el propio sitio. */
const INTERNAL_DIRS = ['/api/__sitemap__/']

/** `buyers/[id]/news.get.ts` → `/api/buyers/{id}/news`. Sin método en el nombre, contesta a todos. */
function routeOf(file: string): { route: string, method: string | undefined } {
  const [, path, method] = /^(.*?)(?:\.(get|post|put|patch|delete))?\.ts$/.exec(file)!
  const route = `/api/${path}`.replace(/\/index$/, '').replace(/\[(?:\.\.\.)?([^\]]+)\]/g, '{$1}')
  return { route, method }
}

const handlers = (readdirSync(API_DIR, { recursive: true }) as string[])
  .map(file => file.replaceAll('\\', '/'))
  .filter(file => file.endsWith('.ts'))
  .map(routeOf)
  .filter(({ route }) => !INTERNAL_DIRS.some(dir => route.startsWith(dir)))
const reads = new Set(handlers.filter(h => h.method === 'get').map(h => h.route))
/** Un archivo sin método en el nombre también puede contestar un GET. */
const answersGet = new Set(handlers.filter(h => h.method === 'get' || !h.method).map(h => h.route))

const paths = openApiDocument.paths as unknown as Record<string, Record<string, Operation>>
const documented = Object.keys(paths).filter(path => paths[path]!.get)

assert.ok(reads.size > 90, `sólo ${reads.size} lecturas: ¿cambió la carpeta de la API?`)

// 1. Cada lectura está documentada o es interna, y nunca las dos cosas.
const missing = [...reads].filter(route => !paths[route]?.get && !INTERNAL[route])
assert.deepEqual(missing, [], 'lecturas sin documentar: sumalas a openapi-reads.ts, o a INTERNAL con el motivo')
assert.deepEqual(Object.keys(INTERNAL).filter(route => !reads.has(route)), [], 'INTERNAL nombra lecturas que ya no existen')
assert.deepEqual(Object.keys(INTERNAL).filter(route => paths[route]?.get), [], 'INTERNAL nombra lecturas documentadas')

// 2. Cada lectura documentada tiene su archivo.
assert.deepEqual(documented.filter(route => !answersGet.has(route)), [], 'lecturas documentadas sin archivo')

// 3. Los parámetros: los de la dirección están declarados, los declarados están en la dirección y no hay repetidos.
const operations = Object.entries(paths).flatMap(([path, methods]) => Object.entries(methods).map(([method, operation]) => ({ path, method, operation })))
for (const { path, method, operation } of operations) {
  const where = `${method.toUpperCase()} ${path}`
  const parameters = operation.parameters ?? []
  const inUrl = [...path.matchAll(/\{([^}]+)\}/g)].map(match => match[1]!)
  assert.deepEqual(parameters.filter(p => p.in === 'path').map(p => p.name).sort(), inUrl.sort(), `${where}: parámetros de la dirección`)
  assert.ok(parameters.filter(p => p.in === 'path').every(p => p.required), `${where}: un parámetro de la dirección es obligatorio`)
  const names = parameters.map(p => `${p.in}:${p.name}`)
  assert.equal(new Set(names).size, names.length, `${where}: parámetros repetidos`)
}

// 4. Los identificadores no se repiten, y las lecturas de openapi-reads.ts explican lo que devuelven.
const ids = operations.flatMap(({ operation }) => operation.operationId ?? [])
assert.deepEqual(ids.filter((id, index) => ids.indexOf(id) !== index), [], 'operationId repetidos')
for (const [path, { get }] of Object.entries(readPaths as unknown as Record<string, { get: Operation }>)) {
  assert.match(get.operationId ?? '', /^[a-z][A-Za-z]+$/, `${path}: operationId`)
  assert.ok(get.summary && get.description, `${path}: resumen y descripción`)
  // Una ruta escrita en los dos archivos se pisa sin aviso.
  assert.equal(paths[path]?.get?.operationId, get.operationId, `${path}: también está en openapi.ts`)
}

// 5. Cada etiqueta usada está presentada.
const tags = new Set((openApiDocument.tags as ReadonlyArray<{ name: string }>).map(tag => tag.name))
const unknown = operations.flatMap(({ operation }) => (operation as { tags?: string[] }).tags ?? []).filter(tag => !tags.has(tag))
assert.deepEqual([...new Set(unknown)], [], 'etiquetas sin presentar')

console.log(`openapi-coverage.test OK — ${documented.length} lecturas documentadas, ${Object.keys(INTERNAL).length} internas`)
