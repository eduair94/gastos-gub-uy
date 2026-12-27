import { callTool, describeTools } from '../../../packages/mcp/src/call'
import type { SiteApi } from '../../../packages/mcp/src/api'
import { INSTRUCTIONS, SERVER_INFO } from '../../../packages/mcp/src/instructions'
import type { ToolDef } from '../../../packages/mcp/src/tools'

/**
 * El protocolo del servidor MCP remoto: JSON-RPC 2.0 sobre un `POST`, sin sesión.
 *
 * Está escrito a mano porque son cinco mensajes. El SDK trae un transporte con sesiones en memoria, y
 * el sitio corre en dos workers que no la comparten.
 */

/** Las versiones que sabe contestar. La primera es la que se ofrece a un cliente más nuevo. */
export const PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']

/** Un lote más largo es un abuso: cada mensaje puede ser una consulta a la base. */
const MAX_BATCH = 5

export interface RpcContext {
  api: SiteApi
  site: string
  /** Hay una sesión del sitio o una clave. */
  signedIn: boolean
  /** La clave tiene permiso de escritura. Una sesión del navegador no alcanza. */
  canWrite: boolean
}

interface RpcMessage { jsonrpc?: unknown, id?: unknown, method?: unknown, params?: unknown }

const failure = (id: unknown, code: number, message: string) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } })

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

function canUse({ signedIn, canWrite }: RpcContext) {
  return ({ access }: ToolDef) => !access || (access === 'write' ? canWrite : signedIn)
}

async function answer(message: unknown, context: RpcContext): Promise<object | null> {
  if (!isRecord(message) || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
    return failure(isRecord(message) ? message.id : null, -32600, 'Invalid request')
  }
  const { id, method } = message as RpcMessage
  // Una notificación no lleva `id` y no se contesta.
  if (id === undefined) return null

  const params = isRecord(message.params) ? message.params : {}
  const result = (value: object) => ({ jsonrpc: '2.0', id, result: value })

  switch (method) {
    case 'initialize': {
      const asked = String(params.protocolVersion)
      return result({
        protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
        capabilities: { tools: {} },
        serverInfo: { ...SERVER_INFO, websiteUrl: context.site },
        instructions: INSTRUCTIONS,
      })
    }
    case 'ping':
      return result({})
    case 'tools/list':
      return result({ tools: describeTools(canUse(context)) })
    case 'tools/call': {
      const meta = isRecord(params._meta) ? params._meta : {}
      return result(await callTool(context.api, params.name, params.arguments, {
        allowed: canUse(context),
        site: context.site,
        // Un modelo con poco contexto pide respuestas más cortas.
        maxChars: typeof meta.maxChars === 'number' ? meta.maxChars : undefined,
      }))
    }
    default:
      return failure(id, -32601, `Method not found: ${String(method).slice(0, 80)}`)
  }
}

/** La respuesta al cuerpo recibido, o `null` si sólo traía notificaciones. */
export async function handleRpc(body: unknown, context: RpcContext): Promise<object | object[] | null> {
  if (!Array.isArray(body)) return answer(body, context)
  if (!body.length || body.length > MAX_BATCH) return failure(null, -32600, `A batch takes 1 to ${MAX_BATCH} messages`)
  const answers = await Promise.all(body.map(message => answer(message, context)))
  const sent = answers.filter(item => item !== null)
  return sent.length ? sent : null
}
