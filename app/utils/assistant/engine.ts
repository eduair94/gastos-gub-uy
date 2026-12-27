import { reactive, type Ref } from 'vue'
import { readStored, writeStored } from '../safe-storage'
import { ChatFailure, failureOf } from './failure'
import { CONNECT_TIMEOUT_MS, guardCall, type PageLife, SIGN_IN_TIMEOUT_MS } from './guard'
import { createMcpClient, type McpTool, toModelTools } from './mcp'
import type { ModelTool } from './messages'
import { type Ask, askProvider, budgetOf, isProviderId, modelsFor, type ProviderId } from './providers'
import { askPuter, enterPuter, leavePuter, loadPuter, PUTER_MODELS, type PuterLike } from './puter'
import { ASSISTANT } from './site'

/** Con qué se contesta: la cuenta de Puter de quien pregunta, o su clave de un proveedor. */
export type EngineId = ProviderId | 'puter'

export interface ChatStep { id: number, family: string, detail: string, state: 'running' | 'done' | 'error' }

const KEY = `${ASSISTANT.storage}:assistant:key`
const MODEL = (engine: EngineId) => `${ASSISTANT.storage}:assistant:model:${engine}`
/** Si el elegido no está, se prueba con dos más. */
const FALLBACKS = 2

// `window.fetch` falla si se lo llama con otro objeto como `this`.
const browserFetch: typeof fetch = (input, init) => fetch(input, init)

function storedKey(): { by: ProviderId, key: string } | undefined {
  try {
    const { by, key } = JSON.parse(readStored(KEY) ?? '{}')
    return isProviderId(by) && typeof key === 'string' && key ? { by, key } : undefined
  }
  catch {
    return undefined
  }
}

export function createEngine({ page }: { page: PageLife }) {
  const mcp = createMcpClient(browserFetch, ASSISTANT.mcp, `${ASSISTANT.storage}-assistant`)
  const state = reactive({
    /** El motor conectado, o vacío. */
    id: '' as EngineId | '',
    connecting: '' as '' | 'puter' | 'key',
    /** La cuenta de Puter. Vacío en una cuenta temporal. */
    person: '',
    model: '',
    models: [] as string[],
  })
  let puter: PuterLike | undefined
  let apiKey = ''
  let order: string[] = []
  let instructions = ''
  let tools: McpTool[] = []

  async function loadTools() {
    if (tools.length) return
    const opened = await guardCall(signal => mcp.open(signal), { timeoutMs: CONNECT_TIMEOUT_MS, page }).catch((error) => {
      throw new ChatFailure('tools', failureOf(error).message, { cause: error })
    })
    instructions = opened.instructions
    tools = opened.tools
  }

  function pickModel(model: string) {
    if (!state.id || !state.models.includes(model)) return
    state.model = model
    order = [model, ...state.models.filter(one => one !== model).slice(0, FALLBACKS)]
    writeStored(MODEL(state.id), model === state.models[0] ? null : model)
  }

  function connected(id: EngineId, models: string[]) {
    state.models = models
    state.id = id
    const chosen = readStored(MODEL(id))
    pickModel(chosen && models.includes(chosen) ? chosen : models[0]!)
  }

  async function connectPuter() {
    state.connecting = 'puter'
    try {
      const client = puter ??= await guardCall(loadPuter, { timeoutMs: CONNECT_TIMEOUT_MS })
      const user = await guardCall(() => enterPuter(client), { timeoutMs: client.auth.isSignedIn() ? CONNECT_TIMEOUT_MS : SIGN_IN_TIMEOUT_MS })
        .catch((error) => { throw new ChatFailure('popup', failureOf(error).message, { cause: error }) })
      state.person = user?.is_temp ? '' : user?.username ?? ''
      await loadTools()
      connected('puter', PUTER_MODELS)
    }
    finally {
      state.connecting = ''
    }
  }

  async function connectKey(by: ProviderId, key: string, keep: boolean) {
    state.connecting = 'key'
    try {
      const [models] = await Promise.all([
        guardCall(signal => modelsFor(browserFetch, by, key, signal), { timeoutMs: CONNECT_TIMEOUT_MS }),
        loadTools(),
      ])
      apiKey = key
      state.person = ''
      if (keep) writeStored(KEY, JSON.stringify({ by, key }))
      connected(by, models)
    }
    catch (error) {
      // Una clave guardada que ya no sirve fallaría en cada visita. Un corte de red, no.
      if (failureOf(error).code === 'key' && storedKey()?.key === key) writeStored(KEY, null)
      throw error
    }
    finally {
      state.connecting = ''
    }
  }

  /** Al abrir: la clave guardada, o la sesión de Puter que sigue viva. Trae Puter para que el clic abra su ventana. */
  async function resume() {
    const stored = storedKey()
    if (stored) return connectKey(stored.by, stored.key, false)
    // Si no carga, el botón lo reintenta y muestra el motivo.
    puter = await loadPuter().catch(() => undefined)
    if (puter?.auth.isSignedIn() && !state.id && !state.connecting) await connectPuter()
  }

  function leave() {
    if (state.id === 'puter') leavePuter(puter)
    else writeStored(KEY, null)
    apiKey = ''
    Object.assign(state, { id: '', person: '', model: '', models: [] })
    // Las herramientas de la cuenta dependen de la sesión del sitio: se leen de nuevo al conectar.
    tools = []
  }

  function ask(request: Ask) {
    if (state.id === 'puter' && puter) return askPuter(puter, request)
    if (!state.id || state.id === 'puter') throw new ChatFailure('session')
    return askProvider(browserFetch, state.id, apiKey, request)
  }

  let lastStep = 0
  /** Una línea por cada búsqueda del turno. Se la encuentra por su número: Vue devuelve otro objeto. */
  function trackStep(steps: Ref<ChatStep[]>, family: string, detail: string): (to: ChatStep['state']) => void {
    const id = ++lastStep
    steps.value = [...steps.value, { id, family, detail, state: 'running' }]
    return (to) => {
      steps.value = steps.value.map(step => step.id === id ? { ...step, state: to } : step)
    }
  }

  return {
    state, connectPuter, connectKey, resume, leave, pickModel, ask, trackStep,
    callTool: mcp.call,
    budget: () => budgetOf(state.id || 'puter'),
    instructions: () => instructions,
    tools: (): ModelTool[] => toModelTools(tools, budgetOf(state.id || 'puter').short),
    /** La lista de trabajo del turno. El bucle saca de acá el modelo que no está. */
    order: () => order,
    answered(model: string) {
      state.model = model
    },
  }
}
