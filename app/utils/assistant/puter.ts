import { writeStored } from '../safe-storage'
import { ChatFailure, wordsOf } from './failure'
import { type ContentBlock, messageText, type ModelMessage, type ModelTool, parseArgs } from './messages'
import { type Ask, PLACEHOLDER_SIGNATURE } from './providers'

/**
 * El camino de un botón. Quien pregunta entra con su cuenta de Puter y cada llamada se descuenta de SU
 * cuota, que es gratis todos los meses. El sitio no paga nada y no guarda ninguna clave.
 */
const SCRIPT = 'https://js.puter.com/v2/'

/**
 * El mejor primero. Todos leen imágenes y llaman herramientas. `gemini-2.5-flash-lite` es más barato,
 * pero preguntaba en vez de buscar (medido el 21-09-2026).
 */
export const PUTER_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gpt-5.6-luna']

export interface PuterUser { username?: string, is_temp?: boolean }
export interface PuterLike {
  auth: {
    isSignedIn: () => boolean
    signIn: (options?: { attempt_temp_user_creation?: boolean }) => Promise<PuterUser>
    getUser: () => Promise<PuterUser>
    signOut: () => void
  }
  ai: {
    chat: (messages: ModelMessage[], testMode: boolean, options: { model: string, tools?: ModelTool[], signal?: AbortSignal }) => Promise<{ message?: ModelMessage }>
  }
}

export function puterFailure(error: unknown): ChatFailure {
  if (error instanceof ChatFailure) return error
  const words = wordsOf(error)
  const code = /insufficient|funds|credit|allowance|usage.?limit|quota|payment|\b402\b/.test(words)
    ? 'credit'
    : /context.?(?:length|window)|too.?(?:long|large|many.?tokens)|maximum.?context/.test(words)
      ? 'long'
      : /too_many|rate.?limit|\b429\b/.test(words)
        ? 'busy'
        : /not.?signed|unauthori[sz]ed|\b401\b|sign.?in|session|reauth|token.?(?:auth|invalid|expired)/.test(words)
          ? 'session'
          // Puter prueba varios proveedores. Si fallan todos, otro modelo puede andar.
          : /upstream|provider|model|not.?found|unsupported|unavailable/.test(words) ? 'model' : 'failed'
  return new ChatFailure(code, words.slice(0, 160), { cause: error })
}

let loading: Promise<PuterLike> | undefined

/** Trae la librería una sola vez, y recién cuando alguien abre el chat. */
export function loadPuter(): Promise<PuterLike> {
  const scope = window as unknown as { puter?: PuterLike, puter_socket_enabled?: boolean }
  if (scope.puter) return Promise.resolve(scope.puter)
  // Se lee al arrancar la librería. Es para archivos, que acá no se usan.
  scope.puter_socket_enabled = false
  loading ??= new Promise<PuterLike>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = SCRIPT
    script.async = true
    script.onload = () => {
      if (!scope.puter) return reject(new ChatFailure('load'))
      // Sin cuota, Puter tapa la página con una ventana en inglés, aunque el modelo siguiente conteste.
      // Abre una sola a la vez: ésta queda cerrada, y el motivo se cuenta en el chat.
      document.head.append(document.createElement('usage-limit-dialog'))
      resolve(scope.puter)
    }
    script.onerror = () => {
      script.remove()
      reject(new ChatFailure('load'))
    }
    document.head.append(script)
  })
  loading.catch(() => {
    loading = undefined
  })
  return loading
}

/**
 * Abre la ventana de ingreso. Llamalo adentro del clic, sin ningún `await` antes: si no, el navegador la
 * bloquea.
 */
export async function enterPuter(puter: PuterLike): Promise<PuterUser> {
  try {
    if (!puter.auth.isSignedIn()) return await puter.auth.signIn({ attempt_temp_user_creation: true })
    return await puter.auth.getUser()
  }
  catch (error) {
    throw new ChatFailure('popup', wordsOf(error).slice(0, 160), { cause: error })
  }
}

/** También lo que la librería deja guardado: la próxima persona de este aparato no entra con esa cuenta. */
export function leavePuter(puter: PuterLike | undefined) {
  try {
    puter?.auth.signOut()
  }
  catch { /* ya estaba afuera */ }
  try {
    for (const name of Object.keys(localStorage)) if (name.startsWith('puter.')) writeStored(name, null)
  }
  catch { /* sin almacenamiento no hay nada que borrar */ }
}

/**
 * Puter convierte `tool_calls` a sus propios bloques `tool_use` y pierde la firma de Gemini en el
 * camino. Guarda, en cambio, el `extra_content` de un bloque propio. Por eso los turnos del modelo van
 * en ESA forma.
 */
export function forPuter(messages: ModelMessage[], model: string): ModelMessage[] {
  const gemini = /gemini/i.test(model)
  return messages.map((message) => {
    if (message.role !== 'assistant' || !message.tool_calls?.length) return message
    const text = messageText(message)
    const blocks = message.tool_calls.map((call, index): ContentBlock => {
      const signature = call.extra_content?.google?.thought_signature ?? (index === 0 ? PLACEHOLDER_SIGNATURE : undefined)
      return {
        type: 'tool_use',
        id: call.id,
        name: call.function?.name ?? '',
        input: parseArgs(call.function?.arguments),
        ...(gemini && signature ? { extra_content: { google: { thought_signature: signature } } } : {}),
      }
    })
    return { role: 'assistant', content: [...(text ? [{ type: 'text', text }] : []), ...blocks] }
  })
}

export async function askPuter(puter: PuterLike, { model, messages, tools, signal }: Ask): Promise<ModelMessage> {
  try {
    const answer = await puter.ai.chat(forPuter(messages, model), false, { model, signal, ...(tools.length ? { tools } : {}) })
    if (!answer?.message) throw new ChatFailure('blocked')
    return answer.message
  }
  catch (error) {
    throw puterFailure(error)
  }
}
