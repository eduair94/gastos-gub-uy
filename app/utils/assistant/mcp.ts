import { ChatFailure } from './failure'
import type { ModelTool } from './messages'

/** Una herramienta, como la describe un servidor MCP. */
export interface McpTool {
  name: string
  title?: string
  description?: string
  inputSchema?: Record<string, unknown>
  _meta?: { core?: boolean }
}

export interface ToolAnswer { text: string, isError: boolean }

/** El mensaje JSON-RPC, llegue como JSON o como un evento de Streamable HTTP. */
export function parseRpc(body: string): { result?: unknown, error?: { message?: string } } {
  const trimmed = body.trim()
  if (trimmed.startsWith('{')) return JSON.parse(trimmed)
  const events = trimmed.split('\n').filter(line => line.startsWith('data:')).map(line => line.slice(5).trim()).filter(Boolean)
  if (!events.length) throw new ChatFailure('tools', 'empty')
  return JSON.parse(events.at(-1)!)
}

export function createMcpClient(fetcher: typeof fetch, url: string, clientName: string) {
  let id = 0
  async function rpc<T>(method: string, params: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
    const response = await fetcher(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'accept': 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }),
      signal,
    })
    if (!response.ok) throw new ChatFailure(response.status === 429 ? 'busy' : 'tools', String(response.status))
    const { result, error } = parseRpc(await response.text())
    if (error) throw new ChatFailure('tools', error.message)
    return result as T
  }
  return {
    /** Las instrucciones y las herramientas del sitio. */
    async open(signal?: AbortSignal): Promise<{ instructions: string, tools: McpTool[] }> {
      const [hello, list] = await Promise.all([
        rpc<{ instructions?: string }>('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: clientName, version: '1.0.0' } }, signal),
        rpc<{ tools?: McpTool[] }>('tools/list', {}, signal),
      ])
      return { instructions: hello?.instructions ?? '', tools: list?.tools ?? [] }
    },
    async call(name: string, args: Record<string, unknown>, maxChars: number, signal?: AbortSignal): Promise<ToolAnswer> {
      const result = await rpc<{ content?: { text?: string }[], isError?: boolean }>('tools/call', { name, arguments: args, _meta: { maxChars } }, signal)
      return { text: (result?.content ?? []).map(part => part.text ?? '').join('\n').trim() || '[]', isError: Boolean(result?.isError) }
    },
  }
}
export type McpClient = ReturnType<typeof createMcpClient>

/** Las herramientas como las recibe un modelo. `short`: sólo las principales, para uno con poco contexto. */
export function toModelTools(tools: McpTool[], short = false): ModelTool[] {
  const core = tools.filter(tool => tool._meta?.core)
  return (short && core.length ? core : tools).map(({ name, description, inputSchema }) => {
    const { $schema: _, ...schema } = inputSchema ?? {}
    return {
      type: 'function',
      function: { name, description: (description ?? name).slice(0, short ? 500 : 2000), parameters: schema.type ? schema : { type: 'object', properties: {} } },
    }
  })
}
