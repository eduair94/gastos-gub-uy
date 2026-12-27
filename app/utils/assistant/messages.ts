/**
 * La conversación con un modelo, en el formato de Chat Completions. Lo hablan Puter y los cinco
 * proveedores, y es el que se guarda: una charla empezada con uno sigue con otro.
 */
export interface ToolCall {
  id: string
  type?: 'function'
  function: { name: string, arguments: string }
  /** Gemini firma lo que pensó y pide la firma de vuelta. */
  extra_content?: { google?: { thought_signature?: string } }
}

export interface ContentBlock {
  type?: string
  text?: string
  image_url?: { url: string }
  id?: string
  name?: string
  input?: Record<string, unknown>
  extra_content?: ToolCall['extra_content']
}

export interface ModelMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content?: string | null | ContentBlock[]
  tool_calls?: ToolCall[]
  tool_call_id?: string
}

export interface ModelTool {
  type: 'function'
  function: { name: string, description: string, parameters: Record<string, unknown> }
}

export function messageText(message: ModelMessage | undefined): string {
  const content = message?.content
  if (typeof content === 'string') return content.trim()
  return Array.isArray(content) ? content.map(part => part.text ?? '').join('').trim() : ''
}

/** Lo que manda quien pregunta: texto, o texto e imágenes (direcciones `data:`). */
export function userMessage(text: string, images: string[] = []): ModelMessage {
  if (!images.length) return { role: 'user', content: text }
  return {
    role: 'user',
    content: [...(text ? [{ type: 'text', text }] : []), ...images.map(url => ({ type: 'image_url', image_url: { url } }))],
  }
}

/** Los argumentos que escribió el modelo. Lo que no sea un objeto cuenta como ninguno. */
export function parseArgs(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, unknown>
  try {
    const value = JSON.parse(String(raw || '{}'))
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  }
  catch {
    return {}
  }
}
