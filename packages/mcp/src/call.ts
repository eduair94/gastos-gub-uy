import type { SiteApi } from './api.js'
import { shapeResult } from './shape.js'
import { missingArgument, readArguments, type ToolDef, tools } from './tools.js'

export interface ToolResult {
  content: { type: 'text', text: string }[]
  isError?: true
}

const answer = (text: string): ToolResult => ({ content: [{ type: 'text', text }] })
const failure = (text: string): ToolResult => ({ ...answer(text), isError: true })

export interface CallOptions {
  /** Las herramientas que puede usar quien llama. */
  allowed?: (tool: ToolDef) => boolean
  maxChars?: number | undefined
  /** El origen del sitio, para los enlaces. */
  site: string
}

/** Las direcciones que devuelven titulares. */
const PRESS_PATH = /^\/api\/(?:v1\/)?(?:prensa|seguimientos)(?:[/?]|$)/

/** Corre una herramienta. Una falla es un resultado con `isError`: el modelo la lee y corrige el pedido. */
export async function callTool(api: SiteApi, name: unknown, args: unknown, { allowed = () => true, maxChars, site }: CallOptions): Promise<ToolResult> {
  const tool = tools.find(t => t.name === name)
  if (!tool) return failure(`Unknown tool: ${String(name).slice(0, 80)}`)
  if (!allowed(tool)) return failure(`${tool.name} needs an account. Sign in, or send an API key${tool.access === 'write' ? ' with the write scope' : ''}.`)

  const { input, unknown } = readArguments(tool, (args && typeof args === 'object' && !Array.isArray(args) ? args : {}) as Record<string, unknown>)
  if (unknown.length) {
    const known = Object.keys(tool.inputSchema.properties)
    return failure(`${tool.name} has no argument "${unknown.join('", "').slice(0, 200)}". ${known.length ? `Use: ${known.join(', ')}` : 'It takes none'}.`)
  }
  const missing = missingArgument(tool, input)
  if (missing) return failure(`${tool.name} needs the argument "${missing}".`)

  let source = ''
  const recorded: SiteApi = {
    get: (path, params) => {
      source = path
      // Dos medios piden que la IA no use su contenido. La API los saca cuando quien lee es un modelo.
      return api.get(path, PRESS_PATH.test(path) ? { ...params, para: 'ia' } : params)
    },
    post: (path, body) => api.post(path, body),
  }
  try {
    const result = await tool.run(recorded, input)
    return answer(shapeResult(result, { maxChars, site, source }))
  }
  catch (error) {
    return failure(error instanceof Error ? error.message : String(error))
  }
}

/** La descripción de cada herramienta en el formato de MCP. */
export function describeTools(allowed: (tool: ToolDef) => boolean = () => true) {
  return tools.filter(allowed).map(tool => ({
    name: tool.name,
    title: tool.title,
    description: tool.description,
    inputSchema: tool.inputSchema,
    annotations: { title: tool.title, readOnlyHint: tool.access !== 'write', destructiveHint: false, openWorldHint: false },
    ...(tool.core ? { _meta: { core: true } } : {}),
  }))
}
