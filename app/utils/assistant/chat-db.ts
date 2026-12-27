/**
 * Dónde viven las charlas en este navegador: IndexedDB, porque una pesa hasta medio megabyte y
 * localStorage le da cinco a todo el sitio.
 * Cualquier acceso puede fallar (modo privado, disco lleno, datos bloqueados). El chat nunca depende de
 * esto: sin base guarda en memoria y `persistent` lo dice.
 */
import type { AssistantChat, ChatSummary } from './chats'
import { keptImages } from './images'

/** Lo que necesita la lista, sin leer cada charla. */
export interface ChatHead {
  id: string
  /** La cuenta dueña; '' para una charla de quien usa este navegador. */
  owner: string
  /** La revisión de la cuenta con la que esta copia quedó pareja; 0 si nunca lo estuvo. */
  rev: number
  /** Algo de acá todavía no llegó a la cuenta. */
  dirty: boolean
  /** Borrada acá. Queda sin su texto hasta que la cuenta lo sepa, para que otra pestaña no la reviva. */
  deletedAt?: number
  summary: ChatSummary
  images?: string[]
  /** Las imágenes que la cuenta ya tiene. */
  sentImages?: string[]
}

export interface ChatRecord extends ChatHead {
  chat?: AssistantChat
}

export interface ChatStore {
  readonly persistent: boolean
  heads(): Promise<ChatHead[]>
  get(id: string): Promise<ChatRecord | undefined>
  /**
   * Lee, cambia y escribe una charla en un solo paso: dos pestañas nunca se pisan. `change` devuelve el
   * registro nuevo, `null` para borrarlo o `undefined` para dejarlo igual.
   */
  update(
    id: string,
    change: (current: ChatRecord | undefined) => ChatRecord | null | undefined
  ): Promise<ChatRecord | undefined>
  image(id: string): Promise<string | undefined>
  putImage(id: string, data: string): Promise<void>
  /** Borra toda imagen que no sea una de éstas. */
  sweepImages(kept: ReadonlySet<string>): Promise<void>
}

/** Más que el aviso con «Deshacer». */
export const UNDO_WINDOW_MS = 15_000

/** Borra las imágenes que ninguna charla nombra. Una charla borrada las nombra mientras se pueda deshacer. */
export async function sweepImages(store: ChatStore, now = Date.now()): Promise<void> {
  const live = (await store.heads()).filter(
    head => !head.deletedAt || now - head.deletedAt < UNDO_WINDOW_MS,
  )
  const kept = keptImages(
    live.map(head => ({ images: head.images, usedAt: head.summary.updatedAt })),
  )
  await store.sweepImages(kept).catch(() => {})
}

export function memoryChatStore(): ChatStore {
  const records = new Map<string, ChatRecord>()
  const images = new Map<string, string>()
  const copy = <T>(value: T): T => (value === undefined ? value : JSON.parse(JSON.stringify(value)))
  return {
    persistent: false,
    heads: async () => [...records.values()].map(({ chat: _, ...head }) => copy(head)),
    get: async id => copy(records.get(id)),
    async update(id, change) {
      const next = change(copy(records.get(id)))
      if (next === null) records.delete(id)
      else if (next) records.set(id, copy(next))
      return copy(records.get(id))
    },
    image: async id => images.get(id),
    async putImage(id, data) {
      images.set(id, data)
    },
    async sweepImages(kept) {
      for (const id of images.keys()) if (!kept.has(id)) images.delete(id)
    },
  }
}

/** Subilo junto con una migración en `onupgradeneeded`. Una pestaña vieja se cierra sola. */
const DB_VERSION = 1
const HEADS = 'heads'
const BODIES = 'bodies'
const IMAGES = 'images'
/** Safari a veces deja sin contestar un pedido de apertura: el chat no lo espera. */
const OPEN_TIMEOUT_MS = 4_000

const done = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

function openDb(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('IndexedDB did not open')), OPEN_TIMEOUT_MS)
    const request = indexedDB.open(name, DB_VERSION)
    request.onupgradeneeded = () => {
      request.result.createObjectStore(HEADS, { keyPath: 'id' })
      request.result.createObjectStore(BODIES, { keyPath: 'id' })
      request.result.createObjectStore(IMAGES)
    }
    request.onsuccess = () => {
      clearTimeout(timer)
      resolve(request.result)
    }
    request.onerror = () => {
      clearTimeout(timer)
      reject(request.error)
    }
  })
}

/** La base del navegador, o memoria cuando no hay base. */
export async function openChatStore(name: string): Promise<ChatStore> {
  let db: IDBDatabase | null
  try {
    db = await openDb(name)
  }
  catch {
    return memoryChatStore()
  }
  const connection = async () => {
    if (db) return db
    db = await openDb(name)
    return watched(db)
  }
  const watched = (opened: IDBDatabase) => {
    opened.onversionchange = () => {
      opened.close()
      db = null
    }
    opened.onclose = () => {
      db = null
    }
    return opened
  }
  watched(db)

  /** Un cambio está hecho cuando llegó al disco: un disco lleno falla al cerrar la transacción. */
  const committed = (tx: IDBTransaction) =>
    new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'))
    })

  return {
    persistent: true,
    async heads() {
      const tx = (await connection()).transaction(HEADS)
      return done<ChatHead[]>(tx.objectStore(HEADS).getAll())
    },
    async get(id) {
      const tx = (await connection()).transaction([HEADS, BODIES])
      const [head, body] = await Promise.all([
        done<ChatHead | undefined>(tx.objectStore(HEADS).get(id)),
        done<AssistantChat | undefined>(tx.objectStore(BODIES).get(id)),
      ])
      return head && { ...head, chat: body }
    },
    async update(id, change) {
      const tx = (await connection()).transaction([HEADS, BODIES], 'readwrite')
      const heads = tx.objectStore(HEADS)
      const bodies = tx.objectStore(BODIES)
      const head = heads.get(id)
      const body = bodies.get(id)
      let result: ChatRecord | undefined
      body.onsuccess = () => {
        const current: ChatRecord | undefined = head.result && {
          ...head.result,
          chat: body.result,
        }
        const next = change(current)
        result = next === undefined ? current : (next ?? undefined)
        if (next === undefined) return
        if (next === null) {
          heads.delete(id)
          bodies.delete(id)
          return
        }
        const { chat, ...rest } = next
        heads.put(rest)
        if (chat) bodies.put(chat)
        else bodies.delete(id)
      }
      await committed(tx)
      return result
    },
    async image(id) {
      const tx = (await connection()).transaction(IMAGES)
      return done<string | undefined>(tx.objectStore(IMAGES).get(id))
    },
    async putImage(id, data) {
      const tx = (await connection()).transaction(IMAGES, 'readwrite')
      tx.objectStore(IMAGES).put(data, id)
      await committed(tx)
    },
    async sweepImages(kept) {
      const tx = (await connection()).transaction(IMAGES, 'readwrite')
      const images = tx.objectStore(IMAGES)
      const keys = images.getAllKeys()
      keys.onsuccess = () => {
        for (const id of keys.result) if (!kept.has(String(id))) images.delete(id)
      }
      await committed(tx)
    },
  }
}

/**
 * Al salir, este navegador olvida las charlas de la cuenta. La que nunca llegó a la cuenta queda, sin
 * mostrarse, hasta que la misma persona vuelva: borrarla perdería la única copia.
 */
export async function forgetAccountChats(store: ChatStore, keep = ''): Promise<void> {
  for (const head of await store.heads())
    if (head.owner && head.owner !== keep)
      await store.update(head.id, current => (current?.dirty ? undefined : null))
  await sweepImages(store)
}
