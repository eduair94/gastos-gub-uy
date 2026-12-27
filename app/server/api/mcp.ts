import { createError, defineEventHandler, getRequestHeader, readRawBody, setResponseHeader, setResponseStatus } from 'h3'
import { useRuntimeConfig } from '#imports'
import type { SiteApi } from '../../../packages/mcp/src/api'
import { handleRpc } from '../utils/mcp-rpc'
import { openApiDocument } from '../utils/openapi'
import { MCP_READ_HEADER } from '../utils/request-origin'

/**
 * `/api/mcp`: el servidor MCP del sitio, por HTTP y sin instalar nada.
 *
 * Lo usan la burbuja del asistente y cualquier cliente MCP. Las herramientas son las de
 * [packages/mcp](../../../packages/mcp/README.md): se escriben una sola vez.
 *
 * Cada herramienta lee la API pública por adentro del proceso. `event.$fetch` copia la sesión, la
 * clave y la IP de quien pregunta. `MCP_READ_HEADER` hace que cada lectura gaste el cupo de su ruta.
 */

/** Una pregunta entra en pocos KB. */
const MAX_BODY = 64 * 1024
/** La lectura más lenta medida tarda 10 s. Pasado esto el modelo sigue sin ese dato. */
const READ_TIMEOUT_MS = 30_000

interface FetchFailure { statusCode?: number, statusMessage?: string, message?: string, data?: { statusMessage?: string, message?: string } }

function readable(path: string, error: FetchFailure): Error {
  const status = error.statusCode ?? 500
  const reason = error.data?.statusMessage || error.data?.message || error.statusMessage || error.message || 'no answer'
  return new Error(`HTTP ${status} on ${path}: ${reason.slice(0, 300)}`)
}

export default defineEventHandler(async (event) => {
  setResponseHeader(event, 'cache-control', 'no-store')
  if (event.method !== 'POST') {
    setResponseHeader(event, 'allow', 'POST, OPTIONS')
    throw createError({ statusCode: 405, statusMessage: 'Send a JSON-RPC message with POST' })
  }
  // Un formulario de otro sitio no puede mandar este tipo sin la consulta previa del navegador.
  if (!/^application\/json\b/i.test(getRequestHeader(event, 'content-type') ?? '')) {
    throw createError({ statusCode: 415, statusMessage: 'Content-Type must be application/json' })
  }
  const raw = await readRawBody(event) ?? ''
  if (raw.length > MAX_BODY) throw createError({ statusCode: 413, statusMessage: 'Message too large' })

  let body: unknown
  try {
    body = JSON.parse(raw)
  }
  catch {
    setResponseStatus(event, 400)
    return { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }
  }

  async function read(path: string, options: Record<string, unknown>): Promise<unknown> {
    let timer: NodeJS.Timeout | undefined
    try {
      return await Promise.race([
        event.$fetch(path, { ...options, headers: { [MCP_READ_HEADER]: '1' } }),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error(`took more than ${READ_TIMEOUT_MS / 1000} s. Narrow the question.`)), READ_TIMEOUT_MS)
        }),
      ])
    }
    catch (error) {
      throw readable(path, error as FetchFailure)
    }
    finally {
      clearTimeout(timer)
    }
  }

  const api: SiteApi = {
    get: (path, query) => path === '/openapi.json' ? Promise.resolve(openApiDocument) : read(path, { query }),
    post: (path, sent) => read(path, { method: 'POST', body: sent }),
  }
  const apiKey = event.context.apiKey as { scopes?: string[] } | null
  const answer = await handleRpc(body, {
    api,
    site: (useRuntimeConfig(event).public.siteUrl as string).replace(/\/$/, ''),
    signedIn: Boolean(event.context.user),
    canWrite: Boolean(apiKey?.scopes?.includes('write')),
  })
  if (answer) return answer
  setResponseStatus(event, 202)
  return null
})
