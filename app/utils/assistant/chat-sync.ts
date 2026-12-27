/**
 * Las charlas como las ve el chat: la lista y todo lo que la cambia. El navegador siempre tiene una
 * copia. Con la cuenta conectada están también ahí, y otro aparato muestra la misma lista.
 * La cuenta decide qué existe y junta turno por turno lo que recibe: ningún aparato pisa a otro. Las
 * dependencias entran de afuera, así que las reglas se prueban sin navegador ni servidor.
 */
import { ref, type Ref } from 'vue'
import type { ChatHead, ChatRecord, ChatStore } from './chat-db'
import { UNDO_WINDOW_MS, forgetAccountChats, sweepImages } from './chat-db'
import { imageIds, isImageData, type ChatPicture } from './images'
import {
  MAX_CHATS,
  blankChat,
  byActivity,
  cleanTitle,
  isExpired,
  mergeChats,
  newChatId,
  readChat,
  summaryOf,
  toStored,
  type AssistantChat,
  type ChatSummary,
} from './chats'

export interface RemoteSummary extends ChatSummary {
  rev: number
}

/** El lado de la cuenta. `owner` viaja para que un pedido nunca caiga en otra cuenta. */
export interface ChatApi {
  list(owner: string): Promise<RemoteSummary[]>
  get(owner: string, id: string): Promise<{ chat: unknown, rev: number } | null>
  /** `goneAt`: la borraron entonces desde otro aparato, o es más vieja que todo lo que guarda la cuenta. */
  put(
    owner: string,
    chat: AssistantChat
  ): Promise<{ goneAt: number } | { rev: number, chat?: unknown }>
  remove(owner: string, id: string): Promise<unknown>
  clear(owner: string): Promise<unknown>
  image(owner: string, id: string): Promise<string | null>
  putImage(owner: string, id: string, data: string): Promise<unknown>
}

export interface AssistantChatsOptions {
  store: ChatStore
  api: ChatApi
  now?: () => number
  /** Otra pestaña tiene que mirar de nuevo. */
  announce?: () => void
}

export interface RemovedChat {
  undo: () => Promise<void>
  commit: () => Promise<void>
}

export type ChatHome = 'account' | 'browser' | 'nowhere'

export function createAssistantChats({
  store,
  api,
  now = Date.now,
  announce = () => {},
}: AssistantChatsOptions) {
  const chats: Ref<ChatSummary[]> = ref([])
  /** Adónde va una charla al guardarse: lo dice la línea de abajo de la lista. */
  const homeOf = (uid: string): ChatHome =>
    uid ? 'account' : store.persistent ? 'browser' : 'nowhere'
  const home: Ref<ChatHome> = ref(homeOf(''))
  let owner = ''
  /** Falso hasta saber la sesión: hasta entonces no se muestra la cuenta de nadie. */
  let settled = false
  /** Lo último que listó la cuenta: las charlas de otro aparato, antes de abrirlas acá. */
  let remote = new Map<string, RemoteSummary>()
  const pictures = new Map<string, string>()
  const onDisk = new Set<string>()
  /** Este navegador no tuvo lugar para una imagen y no hay cuenta que la guarde. */
  const noRoom = ref(false)

  const withChat = (
    record: ChatRecord,
    chat: AssistantChat,
    rest: Partial<ChatRecord>,
  ): ChatRecord => ({
    ...record,
    ...rest,
    chat,
    summary: summaryOf(chat),
    images: imageIds(chat),
  })

  const listed = (head: ChatHead) => head.owner === owner && !head.deletedAt

  async function refresh() {
    const heads = await store.heads().catch(() => [] as ChatHead[])
    const rows = new Map<string, ChatSummary>()
    const hidden = new Set(heads.filter(head => head.deletedAt).map(head => head.id))
    for (const [id, row] of remote) if (!hidden.has(id)) rows.set(id, summaryOf(row))
    for (const head of heads) {
      if (!listed(head)) continue
      const theirs = remote.get(head.id)
      if (!theirs || head.dirty || head.rev === theirs.rev) rows.set(head.id, head.summary)
    }
    chats.value = [...rows.values()].sort(byActivity)
  }
  async function changed() {
    await refresh()
    announce()
  }

  /** Las charlas viejas se van solas, y también las que pasan el tope. */
  async function prune() {
    const heads = await store.heads()
    const live = heads.filter(listed).sort((a, b) => byActivity(a.summary, b.summary))
    const extra = new Set(live.slice(MAX_CHATS).map(head => head.id))
    for (const head of heads)
      if (
        isExpired({ updatedAt: head.deletedAt ?? head.summary.updatedAt }, now())
        || extra.has(head.id)
      )
        await store.update(head.id, () => null)
    await sweepImages(store, now())
  }

  /** Llegan al disco después de la charla que las nombra: un disco lleno sólo pierde la imagen. */
  async function saveImages(chat: AssistantChat) {
    for (const id of imageIds(chat)) {
      const data = pictures.get(id)
      if (!data || onDisk.has(id)) continue
      try {
        await store.putImage(id, data)
        onDisk.add(id)
      }
      catch {
        noRoom.value = !owner
      }
    }
  }

  /** Manda las que la cuenta no tiene. Devuelve las que tiene. */
  async function pushImages(account: string, chat: AssistantChat, already: string[] = []) {
    const sent = new Set(already)
    for (const id of imageIds(chat)) {
      if (sent.has(id)) continue
      const data = pictures.get(id) ?? (await store.image(id).catch(() => undefined))
      if (!data) continue
      if (owner !== account) break
      await api.putImage(account, id, data).catch((error) => {
        if (![400, 404, 413].includes(error?.statusCode)) throw error
      })
      sent.add(id)
    }
    return [...sent]
  }

  /** Los bytes de una imagen: de esta visita, del disco o de la cuenta. `null` si nadie la tiene. */
  async function image(id: string): Promise<string | null> {
    const mine = pictures.get(id) ?? (await store.image(id).catch(() => undefined))
    if (isImageData(mine)) {
      pictures.set(id, mine)
      return mine
    }
    const account = owner
    const theirs = account ? await api.image(account, id).catch(() => null) : null
    if (owner !== account || !isImageData(theirs)) return null
    pictures.set(id, theirs)
    await store.putImage(id, theirs).then(
      () => onDisk.add(id),
      () => {},
    )
    return theirs
  }

  function attach(added: ChatPicture[]) {
    for (const { id, data } of added) pictures.set(id, data)
  }

  /**
   * Lo que se preguntó después de que otro aparato borró la charla sigue en una nueva: la parte borrada no
   * vuelve y quien siguió escribiendo no pierde nada.
   */
  const afterDeletion = (chat: AssistantChat, deletedAt: number): AssistantChat | null => {
    const turns = chat.turns.filter(turn => turn.at > deletedAt)
    if (!turns.length) return null
    return { ...chat, id: newChatId(), title: '', renamedAt: 0, createdAt: deletedAt, turns }
  }

  /** Manda una charla y guarda lo que volvió. Devuelve su id, que cambia si estaba borrada; '' si ya no está. */
  async function push(id: string): Promise<string> {
    const account = owner
    const sent = await store.get(id)
    if (!account || !sent?.chat || sent.owner !== account || !sent.dirty) return id
    const answer = await api.put(account, sent.chat)
    if (owner !== account) return id
    if ('goneAt' in answer) {
      await store.update(id, () => null)
      remote.delete(id)
      const rest = afterDeletion(sent.chat, answer.goneAt)
      return (rest && (await save(rest))?.id) || ''
    }
    const merged = answer.chat ? readChat(answer.chat, now()) : null
    const sentImages = await pushImages(account, sent.chat, sent.sentImages).catch(() => null)
    if (owner !== account) return id
    const saved = await store.update(id, (current) => {
      if (!current?.chat || current.deletedAt) return undefined
      const chat = merged ? mergeChats(current.chat, merged) : current.chat
      const behind
        = current.summary.updatedAt !== sent.summary.updatedAt
          || current.summary.renamedAt !== sent.summary.renamedAt
      return withChat(current, chat, {
        rev: answer.rev,
        dirty: behind || !sentImages,
        ...(sentImages ? { sentImages } : {}),
      })
    })
    if (saved) remote.set(id, { ...saved.summary, rev: answer.rev })
    return id
  }

  /**
   * Una conversación con la cuenta por vez. Una charla subida mientras viaja la lista faltaría en ella y
   * parecería borrada desde otro aparato.
   */
  let line: Promise<unknown> = Promise.resolve()
  function inLine<T>(task: () => Promise<T>): Promise<T> {
    const turn = line.then(task)
    line = turn.catch(() => {})
    return turn
  }

  /**
   * Una charla que la cuenta rechaza no frena a las que siguen: queda pendiente en este navegador. Sin
   * conexión, sin sesión o sin cupo fallarían todas, y la vuelta termina.
   */
  function skipRefused(error: { statusCode?: number }) {
    if (!error?.statusCode || [401, 403, 429].includes(error.statusCode)) throw error
  }

  /** Empareja este navegador con la cuenta. Una falla no cambia nada: la próxima vuelta empieza de cero. */
  const sync = () => inLine(level)
  async function level() {
    const account = owner
    if (!account) return
    const rows = await api.list(account)
    if (owner !== account) return
    remote = new Map(rows.map(row => [row.id, row]))
    for (const head of await store.heads()) {
      if (head.owner !== account) continue
      if (head.deletedAt) {
        if (now() - head.deletedAt < UNDO_WINDOW_MS) continue
        if (remote.has(head.id)) await api.remove(account, head.id)
        remote.delete(head.id)
        await store.update(head.id, () => null)
      }
      else if (head.dirty) await push(head.id).catch(skipRefused)
      // Pudo recibir una pregunta mientras subían las anteriores: esa versión se queda.
      else if (!remote.has(head.id)) await store.update(head.id, current => current?.dirty ? undefined : null)
      if (owner !== account) return
    }
    await sweepImages(store, now())
    await changed()
  }

  /**
   * Al conectar, lo que se preguntó acá se suma a la cuenta. Al desconectar, las charlas de la cuenta dejan
   * este navegador.
   */
  async function setOwner(uid: string) {
    if (settled && owner === uid) return
    settled = true
    if (owner) pictures.clear()
    owner = uid
    remote = new Map()
    home.value = homeOf(uid)
    noRoom.value = false
    await forgetAccountChats(store, uid)
    if (uid)
      for (const head of await store.heads())
        if (!head.owner && owner === uid)
          await store.update(head.id, current =>
            !current || current.deletedAt
              ? null
              : { ...current, owner: uid, rev: 0, dirty: true, sentImages: [] },
          )
    await prune()
    await changed()
    await sync().catch(() => {})
  }

  /** La charla, traída de la cuenta cuando acá no está o está vieja. */
  async function open(id: string): Promise<AssistantChat | null> {
    const mine = await store.get(id).catch(() => undefined)
    if (mine && !listed(mine)) return null
    let latest = mine?.chat
    const theirs = remote.get(id)
    if (owner && theirs && theirs.rev !== mine?.rev) {
      const account = owner
      const answer = await api.get(account, id).catch((error) => {
        if (latest) return null
        throw error
      })
      const chat = answer && readChat(answer.chat, now())
      if (owner !== account) return null
      if (chat) {
        latest = latest ? mergeChats(latest, chat) : chat
        await store
          .update(id, (current) => {
            if (current?.deletedAt) return undefined
            const merged = current?.chat ? mergeChats(current.chat, chat) : chat
            const head = { id, owner: account, rev: 0, dirty: false, summary: summaryOf(merged) }
            return withChat(current ?? head, merged, { rev: answer.rev })
          })
          .catch(() => {})
      }
    }
    return latest ? readChat(latest, now()) : null
  }

  /**
   * Guarda la charla de la pantalla junto con lo que otra pestaña haya escrito. Una borrada mientras tanto
   * no revive: lo que se preguntó después sigue en una nueva.
   */
  async function save(chat: AssistantChat): Promise<AssistantChat | null> {
    const mine = toStored(chat, now())
    if (!mine) return null
    let deletedAt = 0
    let saved: ChatRecord | undefined
    try {
      saved = await store.update(mine.id, (current) => {
        deletedAt = current?.deletedAt ?? 0
        if (deletedAt) return undefined
        const merged = current?.chat ? mergeChats(current.chat, mine) : mine
        const head = { id: mine.id, owner, rev: 0, dirty: true, summary: summaryOf(merged) }
        return withChat(current ?? head, merged, { dirty: true })
      })
    }
    catch {
      const kept = owner ? await api.put(owner, mine).catch(() => null) : null
      if (kept) await pushImages(owner, mine).catch(() => {})
      home.value = kept ? 'account' : 'nowhere'
      return mine
    }
    if (deletedAt) {
      const rest = afterDeletion(mine, deletedAt)
      return rest && save(rest)
    }
    home.value = homeOf(owner)
    if (saved?.chat) await saveImages(saved.chat)
    await prune()
    await changed()
    return saved?.chat ?? null
  }

  async function upload(id: string): Promise<string> {
    if (!owner) return id
    const kept = await inLine(() => push(id)).catch(() => id)
    await changed()
    return kept
  }

  async function rename(id: string, name: string) {
    const title = cleanTitle(name)
    if (!title || !(await open(id))) return
    await store.update(id, current =>
      current?.chat
        ? withChat(current, { ...current.chat, title, renamedAt: now() }, { dirty: true })
        : undefined,
    )
    await changed()
    await upload(id)
  }

  /** Se va de acá en el momento, y de la cuenta cuando se cierra el aviso con «Deshacer». */
  async function remove(id: string): Promise<RemovedChat> {
    const account = owner
    const row = chats.value.find(item => item.id === id)
    let before: ChatRecord | undefined
    await store.update(id, (current) => {
      before = current
      return {
        id,
        owner: account,
        rev: current?.rev ?? 0,
        dirty: true,
        deletedAt: now(),
        images: current?.images,
        summary: { ...(row ?? current?.summary ?? blankChat(now(), id)), title: '' },
      }
    })
    await changed()
    return {
      async undo() {
        await store.update(id, () => before ?? null)
        await changed()
      },
      async commit() {
        await store.update(id, current =>
          current?.deletedAt ? { ...current, images: [] } : undefined,
        )
        await sweepImages(store, now())
        if (!account || owner !== account) return
        await inLine(() => api.remove(account, id))
        remote.delete(id)
        await store.update(id, current => (current?.deletedAt ? null : undefined))
      },
    }
  }

  async function clear() {
    if (owner) await inLine(() => api.clear(owner))
    remote = new Map()
    /** Marcadas, no borradas: una pestaña con una abierta no puede escribirla entera de vuelta. */
    for (const head of await store.heads())
      if (head.owner === owner)
        await store.update(head.id, ({ chat: _, ...current } = { ...head }) => ({
          ...current,
          dirty: true,
          deletedAt: now(),
          images: [],
        }))
    pictures.clear()
    await sweepImages(store, now())
    await changed()
  }

  return {
    chats,
    home,
    noRoom,
    refresh,
    sync,
    setOwner,
    open,
    save,
    upload,
    rename,
    remove,
    clear,
    attach,
    image,
  }
}

export type AssistantChats = ReturnType<typeof createAssistantChats>
