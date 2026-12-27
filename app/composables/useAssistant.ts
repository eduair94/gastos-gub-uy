import type { ChatStep, EngineId } from '~/utils/assistant/engine'
import { type AssistantChat, blankChat, type ChatSummary, type ChatTurn, newChatId, titleFrom } from '~/utils/assistant/chats'
import { openChatStore } from '~/utils/assistant/chat-db'
import { type AssistantChats, type ChatApi, type ChatHome, createAssistantChats } from '~/utils/assistant/chat-sync'
import { blocksFor, type ToolOutput } from '~/utils/assistant/cards'
import { createEngine } from '~/utils/assistant/engine'
import { ChatFailure, type FailureCode, failureOf } from '~/utils/assistant/failure'
import { browserPageLife, guardCall, MODEL_TIMEOUT_MS, TOOL_TIMEOUT_MS } from '~/utils/assistant/guard'
import { plainText } from '~/utils/assistant/markdown'
import { modelHistory, staleNote } from '~/utils/assistant/history'
import { askedText, type ChatPicture, imagesToResend } from '~/utils/assistant/images'
import { type ModelMessage, userMessage } from '~/utils/assistant/messages'
import { ASSISTANT, familyOf, followUpKeys, SERIES_TOOLS, stepDetail, systemPrompt } from '~/utils/assistant/site'
import { runTurn } from '~/utils/assistant/turn'

/**
 * El asistente: una sola conversación en curso para toda la página.
 *
 * La burbuja y `/asistente` muestran el mismo estado. Pasar de una a la otra no corta una respuesta, y
 * navegar tampoco. Vive sólo en el navegador y se arma la primera vez que alguien lo abre.
 */
export type AssistantProblem = FailureCode | 'open' | 'noRoom'

/** Al abrir, la charla de hoy sigue donde quedó. */
const RESUME_WITHIN_MS = 12 * 60 * 60_000
/** Volver a la pestaña consulta la cuenta, pero no en cada cambio. */
const SYNC_EVERY_MS = 30_000
const OPEN_KEY = `${ASSISTANT.storage}:assistant:open`
const SYNC_KEY = `${ASSISTANT.storage}:assistant:sync`

const accountApi: ChatApi = (() => {
  const as = (owner: string) => ({ headers: { 'x-chat-owner': owner }, timeout: 20_000 })
  const at = (path = '') => `${ASSISTANT.account}${path}`
  const missing = (error: { statusCode?: number }) => {
    if (error?.statusCode === 404) return null
    throw error
  }
  return {
    list: async owner => (await $fetch<{ data: never[] }>(at(), as(owner))).data,
    get: (owner, id) => $fetch<{ data: { chat: unknown, rev: number } }>(at(`/${id}`), as(owner)).then(r => r.data).catch(missing),
    put: async (owner, chat) => (await $fetch<{ data: { rev: number } }>(at(`/${chat.id}`), { ...as(owner), method: 'PUT', body: chat })).data,
    remove: (owner, id) => $fetch(at(`/${id}`), { ...as(owner), method: 'DELETE' }),
    clear: owner => $fetch(at(), { ...as(owner), method: 'DELETE' }),
    image: (owner, id) => $fetch<{ data: string }>(at(`/images/${id}`), as(owner)).then(r => r.data).catch(missing),
    putImage: (owner, id, data) => $fetch(at(`/images/${id}`), { ...as(owner), method: 'PUT', body: { data } }),
  }
})()

function createAssistant() {
  const nuxt = useNuxtApp()
  const { $i18n } = nuxt
  const t = $i18n.t as (key: string, params?: Record<string, unknown>) => string
  const router = useRouter()
  const { user } = useAuth()
  const { track } = useAnalytics()
  const site = String(useRuntimeConfig().public.siteUrl).replace(/\/$/, '')
  const page = browserPageLife()
  const engine = createEngine({ page })

  const chat = shallowRef<AssistantChat>(blankChat(Date.now()))
  const turns = computed(() => chat.value.turns)
  const busy = ref(false)
  const steps = ref<ChatStep[]>([])
  const problem = ref<AssistantProblem | ''>('')
  /** Lo que se está escribiendo. Sigue ahí al cerrar la ventana o pasar a pantalla completa. */
  const draft = ref('')
  const pictures = ref<ChatPicture[]>([])
  /** Lo que oye un lector de pantalla al llegar la respuesta. */
  const announcement = ref('')
  /** Contestadas en esta visita. Las demás son de otro momento, y la respuesta dice de cuándo. */
  const fresh = reactive(new Set<string>())

  // ── Las charlas guardadas ──

  const list = ref<ChatSummary[]>([])
  const home = ref<ChatHome>('browser')
  /** Guardarlas en la cuenta es una elección, de cada navegador. */
  const sync = ref(readStored(SYNC_KEY) === '1')
  const signedIn = computed(() => Boolean(user.value))
  const account = computed(() => sync.value && user.value ? user.value.uid : '')

  let channel: BroadcastChannel | undefined
  try {
    channel = new BroadcastChannel(`${ASSISTANT.storage}-assistant`)
  }
  catch { /* un navegador viejo: sus pestañas se encuentran al guardar */ }

  const store: Promise<AssistantChats> = openChatStore(`${ASSISTANT.storage}-assistant`).then(async (db) => {
    const chats = createAssistantChats({ store: db, api: accountApi, announce: () => channel?.postMessage('') })
    watch(chats.chats, value => (list.value = value), { flush: 'sync' })
    watch(chats.home, value => (home.value = value), { immediate: true, flush: 'sync' })
    watch(chats.noRoom, (full) => {
      if (full) problem.value = 'noRoom'
    })
    await chats.refresh()
    return chats
  })
  if (channel) channel.onmessage = () => void store.then(chats => chats.refresh())

  /** La charla de la pantalla, una vez que está guardada: si sale de la lista, la borraron. */
  let listed = ''
  let turn: AbortController | undefined

  /** Pone una charla en pantalla. Lo que esta página ya tenía de ella se queda: sabe más. */
  function show(next: AssistantChat) {
    const mine = new Map(turns.value.map(one => [one.id, one]))
    chat.value = {
      ...next,
      turns: next.turns.map((one) => {
        const own = mine.get(one.id)
        return own?.at === one.at ? own : one
      }),
    }
    writeStored(OPEN_KEY, next.turns.length ? next.id : '', 'sessionStorage')
  }

  function setTurn(next: ChatTurn) {
    chat.value = {
      ...chat.value,
      title: chat.value.title || titleFrom(next.question),
      updatedAt: next.at,
      turns: [...turns.value.filter(one => one.id !== next.id), next],
    }
    writeStored(OPEN_KEY, chat.value.id, 'sessionStorage')
  }

  /** Una pregunta que espera conexión es de su charla. La que está escrita va con la persona. */
  function leaveChat() {
    turn?.abort(new ChatFailure('stopped'))
    if (waiting.value !== 'draft') waiting.value = null
  }

  function newChat() {
    leaveChat()
    chat.value = blankChat(Date.now())
    listed = ''
    problem.value = ''
    writeStored(OPEN_KEY, '', 'sessionStorage')
  }

  async function openChat(id: string): Promise<boolean> {
    if (id === chat.value.id && turns.value.length && !busy.value) {
      const row = list.value.find(one => one.id === id)
      if (!row || row.updatedAt <= chat.value.updatedAt) return true
    }
    if (id !== chat.value.id) leaveChat()
    problem.value = ''
    try {
      const found = await (await store).open(id)
      if (!found) return false
      show(found)
      listed = found.id
      return true
    }
    catch {
      problem.value = 'open'
      return false
    }
  }

  /**
   * Guarda la charla de la pantalla, acá y después en la cuenta. El turno en curso también se guarda,
   * como cortado: si la página se cierra ahora, la pregunta sigue ahí con su «Reintentar».
   */
  async function persist(saving: AssistantChat, upload: boolean) {
    const chats = await store
    const saved = await chats.save(saving)
    if (!saved) return
    if (chat.value === saving && !busy.value) show(saved)
    if (!upload) return
    const id = await chats.upload(saved.id)
    // La borraron desde otro aparato: lo que se preguntó después tiene su propia charla.
    if (id && id !== saved.id && chat.value.id === saved.id) await openChat(id)
  }

  /** Lo que otra pestaña u otro aparato le hizo a la charla de la pantalla. */
  watch([list, busy], async () => {
    if (busy.value || !turns.value.length) return
    const { id, updatedAt, renamedAt } = chat.value
    const row = list.value.find(one => one.id === id)
    if (row) {
      listed = id
      if (row.updatedAt > updatedAt || row.renamedAt > renamedAt) {
        const found = await (await store).open(id).catch(() => null)
        if (found && chat.value.id === id && !busy.value) show(found)
      }
    }
    else if (listed === id) newChat()
  })

  /** Al salir de la cuenta, o al dejar de guardar en ella, su charla deja la pantalla. */
  watch(account, (uid, before) => {
    if (before) newChat()
    void store.then(chats => chats.setOwner(uid)).catch(() => {})
  })

  function setSync(on: boolean) {
    sync.value = on
    writeStored(SYNC_KEY, on ? '1' : null)
    track('assistant_sync', { enabled: on })
  }

  let syncedAt = Date.now()
  page.onReturn(() => {
    if (Date.now() - syncedAt < SYNC_EVERY_MS) return
    syncedAt = Date.now()
    void store.then(chats => chats.sync()).catch(() => {})
  })

  // ── Preguntar ──

  /**
   * Una pregunta hecha antes de conectar: sale sola cuando hay con qué contestarla. `draft` es la que
   * está escrita: se queda en su lugar, con sus imágenes, y todavía se puede cambiar.
   */
  const waiting = ref<{ text: string, id?: string } | 'draft' | null>(null)
  watch(() => engine.state.id, (id) => {
    const next = waiting.value
    if (!id || !next) return
    waiting.value = null
    if (next === 'draft') submit()
    else void send(next.text, next.id)
  })

  /** Dónde está quien pregunta. «Esta empresa» es la de la página abierta. */
  function currentPage() {
    const path = router.currentRoute.value.path
    return path.endsWith(ASSISTANT.page) ? undefined : { path, title: document.title.slice(0, 160) }
  }

  async function read(ids: string[]): Promise<[string, string][]> {
    const chats = await store
    const found = await Promise.all(ids.map(async id => [id, await chats.image(id)] as const))
    return found.filter((one): one is [string, string] => Boolean(one[1]))
  }

  /** Pregunta `text`. Con el `id` de un turno, lo pregunta de nuevo con las imágenes que tenía. */
  async function send(text: string, id = newChatId(), attached: ChatPicture[] = []) {
    const question = text.trim()
    const images = turns.value.find(one => one.id === id)?.images ?? attached.map(({ data: _, ...image }) => image)
    if (!(question || images.length) || busy.value) return
    if (!engine.state.id) {
      waiting.value = { text: question, id }
      return
    }
    const before = turns.value.filter(one => one.id !== id)
    const askedAt = Date.now()
    const asked: ChatTurn = { id, question, ...(images.length ? { images } : {}), askedAt, at: askedAt }
    const controller = turn = new AbortController()
    const { signal } = controller
    const engineId = engine.state.id
    const budget = engine.budget()
    busy.value = true
    problem.value = ''
    steps.value = []
    announcement.value = ''
    setTurn(asked)
    const chatId = chat.value.id
    /** Falso si la persona cambió de charla: la respuesta es de una que ya no está en pantalla. */
    const onScreen = () => chat.value.id === chatId
    if (attached.length) (await store).attach(attached)
    void persist(chat.value, false)
    track('assistant_ask', { engine: engineId, turn: before.length + 1, images: images.length })

    const outputs: ToolOutput[] = []
    const families = new Set<string>()
    async function callTool(name: string, args: Record<string, unknown>) {
      const family = familyOf(name)
      const settle = engine.trackStep(steps, family, stepDetail(args))
      try {
        const result = await guardCall(callSignal => engine.callTool(name, args, budget.toolChars, callSignal), { timeoutMs: TOOL_TIMEOUT_MS, signal, page })
        if (!result.isError) {
          outputs.push({ name, text: result.text })
          families.add(family)
        }
        settle(result.isError ? 'error' : 'done')
        return result
      }
      catch (error) {
        settle('error')
        throw error
      }
    }

    /** Después de la pregunta aunque sea en el mismo milisegundo: gana la versión más nueva del turno. */
    const later = () => Math.max(Date.now(), askedAt + 1)
    try {
      const mine = await read(images.map(image => image.id))
      const earlier = new Map(await read(imagesToResend(before, mine.length)))
      const order = engine.order()
      const { text: said, model, trace, cut } = await runTurn({
        ask: engine.ask,
        models: order,
        system: systemPrompt({
          instructions: engine.instructions(),
          language: $i18n.locale.value === 'en' ? 'English' : 'Spanish',
          today: new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Montevideo' }).format(),
          page: currentPage(),
          short: budget.short,
          note: staleNote(before, askedAt),
        }),
        history: modelHistory(before, `${engineId}:${order[0]}`, budget.historyChars, earlier),
        question: userMessage(askedText(asked, mine.length), mine.map(([, data]) => data)) as ModelMessage,
        tools: engine.tools(),
        callTool,
        guard: run => guardCall(run, { timeoutMs: MODEL_TIMEOUT_MS, signal, page }),
      })
      if (!onScreen()) return
      engine.answered(model)
      const blocks = blocksFor(outputs, said, site, SERIES_TOOLS)
      const cards = blocks.flatMap(block => block.kind === 'cards' ? block.cards : [])
      const at = later()
      fresh.add(id)
      setTurn({
        ...asked,
        at,
        answer: {
          text: said,
          at,
          model: `${engineId}:${model}`,
          blocks,
          followUps: followUpKeys(cards).map(({ key, name }) => t(key, { name })),
          families: [...families],
          trace,
        },
      })
      announcement.value = plainText(said)
      track('assistant_answer', { engine: engineId, tools: outputs.length, cards: cards.length, cut, seconds: Math.round((at - askedAt) / 1000) })
    }
    catch (error) {
      if (!onScreen()) return
      const { code } = failureOf(error)
      setTurn({ ...asked, at: later(), unanswered: code })
      announcement.value = t(`assistant.fail.${code}`)
      if (code !== 'stopped') track('assistant_error', { engine: engineId, reason: code })
      if (code === 'session') {
        // La sesión venció: la pregunta espera y sale sola al volver a entrar.
        waiting.value = { text: question, id }
        engine.leave()
      }
    }
    finally {
      if (turn === controller) {
        turn = undefined
        busy.value = false
        steps.value = []
      }
      if (onScreen()) void persist(chat.value, true)
    }
  }

  const stop = () => turn?.abort(new ChatFailure('stopped'))
  window.addEventListener('pagehide', () => turn?.abort(new ChatFailure('interrupted')))

  /** Lo que está escrito, con sus imágenes. */
  function submit() {
    if (busy.value || !(draft.value.trim() || pictures.value.length)) return
    if (!engine.state.id) {
      waiting.value = 'draft'
      return
    }
    const attached = pictures.value
    const text = draft.value
    pictures.value = []
    draft.value = ''
    void send(text, newChatId(), attached)
  }

  async function connect(run: () => Promise<unknown>) {
    problem.value = ''
    try {
      await run()
      if (engine.state.id) track('assistant_connect', { engine: engine.state.id })
    }
    catch (error) {
      const { code } = failureOf(error)
      problem.value = code
      track('assistant_error', { engine: 'connect', reason: code })
    }
  }

  /** La primera vez que se abre: la charla de hoy y la conexión que ya estaba. */
  let started: Promise<void> | undefined
  function start() {
    started ??= (async () => {
      void connect(engine.resume)
      const chats = await store
      await chats.setOwner(account.value).catch(() => {})
      const remembered = readStored(OPEN_KEY, 'sessionStorage')
      if (remembered === '' || turns.value.length || waiting.value || draft.value) return
      const row = list.value.find(one => remembered ? one.id === remembered : Date.now() - one.updatedAt < RESUME_WITHIN_MS)
      if (row) await openChat(row.id)
    })()
    return started
  }

  return {
    engine: engine.state,
    chat, turns, busy, steps, problem, draft, pictures, announcement, fresh, waiting,
    list, home, sync, signedIn,
    start, send, submit, stop, newChat, openChat, setSync,
    // Sin `await` antes: la ventana de Puter tiene que abrirse adentro del clic.
    connectPuter: () => connect(engine.connectPuter),
    connectKey: (...args: Parameters<typeof engine.connectKey>) => connect(() => engine.connectKey(...args)),
    pickModel: engine.pickModel,
    leave: () => {
      stop()
      engine.leave()
      track('assistant_leave')
    },
    rename: async (id: string, name: string) => (await store).rename(id, name),
    remove: async (id: string) => (await store).remove(id),
    clear: async () => {
      await (await store).clear()
      newChat()
    },
    image: async (id: string) => (await store).image(id),
  }
}

export type Assistant = ReturnType<typeof createAssistant>
export type { EngineId }

let shared: Assistant | undefined

/** Sólo en el navegador. Adentro de un componente que no se pinta en el servidor. */
export function useAssistant(): Assistant {
  // Fuera del componente que lo abrió: cerrar la ventana no corta la respuesta.
  shared ??= effectScope(true).run(createAssistant)!
  return shared
}
