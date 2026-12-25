import { openApiDocument } from './openapi'

interface Operation { parameters?: ReadonlyArray<{ in?: string, name?: string }> }

/** Los parámetros documentados de cada lectura de dirección fija. */
const DOCUMENTED = new Map<string, Set<string>>()
for (const [path, methods] of Object.entries(openApiDocument.paths as Record<string, { get?: Operation }>)) {
  if (!methods.get || path.includes('{')) continue
  DOCUMENTED.set(path, new Set((methods.get.parameters ?? []).flatMap(p => p.in === 'query' && p.name ? [p.name] : [])))
}

/**
 * Los parámetros que esa dirección no documenta.
 *
 * `/api/contracts?minAmount=1000` devuelve el corpus entero: el filtro se llama `amountFrom`. Sin un
 * aviso, quien integra publica 2,2 millones de contratos como si fueran el resultado filtrado.
 */
export function undocumentedParams(url: string): string[] {
  const { pathname, searchParams } = new URL(url, 'http://local')
  const documented = DOCUMENTED.get(pathname)
  if (!documented) return []
  return [...new Set(searchParams.keys())].filter(name => !documented.has(name) && /^[\w.[\]-]{1,40}$/.test(name)).slice(0, 10)
}
