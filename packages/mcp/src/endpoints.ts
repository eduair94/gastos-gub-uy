/**
 * El acceso genérico: cualquier lectura pública del OpenAPI, sin una herramienta propia.
 *
 * Sólo entran direcciones documentadas. Un `GET` sin documentar puede ser de la cuenta de alguien o
 * tener un efecto, como la baja de un correo.
 */
interface Operation {
  summary?: string
  security?: unknown[]
  parameters?: { $ref?: string, name?: string, in?: string, description?: string, schema?: { enum?: unknown[] } }[]
}

interface Document {
  paths?: Record<string, { get?: Operation }>
  components?: { parameters?: Record<string, { name?: string, in?: string, description?: string }> }
}

/** Una exportación es un archivo de varios MB. Una lectura con `security` es de una cuenta. */
function isPublicRead(path: string, operation: Operation | undefined): operation is Operation {
  return Boolean(operation) && !operation!.security?.length && path.startsWith('/api/') && !/\/export$/.test(path)
}

function queryParams(document: Document, operation: Operation) {
  return (operation.parameters ?? [])
    .map(p => (p.$ref ? document.components?.parameters?.[p.$ref.split('/').pop()!] : p))
    .filter(p => p?.in === 'query' && p.name)
    .map(p => ({ name: p!.name!, about: p!.description }))
}

/** Las lecturas públicas. `q` filtra por palabra. */
export function apiReads(openapi: unknown, q?: string): { path: string, about: string | undefined, params: string[] }[] {
  const document = openapi as Document
  const words = String(q ?? '').toLowerCase().split(/\s+/).filter(Boolean)
  const reads = Object.entries(document.paths ?? {}).flatMap(([path, methods]) => {
    if (!isPublicRead(path, methods.get)) return []
    return [{ path, about: methods.get.summary, params: queryParams(document, methods.get).map(p => p.name) }]
  })
  const matching = reads.filter(read => words.every(word => `${read.path} ${read.about}`.toLowerCase().includes(word)))
  // Sin coincidencias sirve más la lista entera que una respuesta vacía.
  return matching.length ? matching : reads
}

/** La dirección pedida, separada de su consulta y con los parámetros que acepta. Falla si no es una lectura pública. */
export function matchRead(openapi: unknown, requested: string): { path: string, query: Record<string, string>, params: string[] } {
  const document = openapi as Document
  const { pathname, searchParams } = new URL(requested, 'http://site.local')
  const path = pathname.replace(/\/+$/, '')
  const paths = document.paths ?? {}
  // La dirección literal gana: `/api/contracts/stats` no es el contrato «stats».
  const template = Object.hasOwn(paths, path)
    ? path
    : Object.keys(paths).find(p => p.includes('{') && new RegExp(`^${p.replace(/\{[^}]+\}/g, '[^/]+')}$`).test(path))
  const operation = template ? paths[template]!.get : undefined
  if (!template || !isPublicRead(template, operation)) {
    throw new Error(`${path} is not a public read of this API. Call list_endpoints to see them.`)
  }
  return { path, query: Object.fromEntries(searchParams), params: queryParams(document, operation).map(p => p.name) }
}
