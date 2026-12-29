/**
 * Caché de un cálculo caro, en dos niveles: la memoria del worker y el Redis que comparten todos.
 *
 * Existe porque `apiCache` de las `routeRules` no alcanza: Nitro arma su clave con el código del
 * handler, así que cada deploy empieza vacío. El cálculo caro lo pagaba el primer lector: 10 s para
 * abrir `/contracts` el 24-12-2026. Esta clave no depende del build.
 *
 * Un valor vencido se entrega igual y se recalcula por detrás. Pasado `keepMs` ya no sirve y se calcula de nuevo.
 * Con `rescue`, ese valor viejo reemplaza al error cuando el cálculo falla.
 *
 * Un cálculo que Mongo cortó por tiempo no es un valor. El 24-12-2026 un deploy guardó la portada del
 * explorador sin mediana, y todos la veían así durante una hora. `isComplete` evita ese guardado.
 */

/** Lo que se usa del `useStorage()` de Nitro. */
export interface CacheStore {
  getItem: (key: string) => Promise<unknown>
  setItem: (key: string, value: unknown, options?: { ttl?: number }) => Promise<unknown>
}

export interface CacheEntry<T> {
  data: T
  /** Cuándo se calculó, en ms. */
  at: number
}

/** Cuánto se espera para recalcular después de un resultado incompleto. */
const RETRY_MS = 60_000

interface SharedCacheOptions<T> {
  /** Prefijo de las claves en el almacén. Cambialo si cambia la forma del dato guardado. */
  prefix: string
  /** Pasado este tiempo el valor se entrega y se recalcula por detrás. */
  freshMs: number
  /** La edad máxima de un valor entregado, en memoria y en el almacén compartido. */
  keepMs: number
  /** Tope de claves en memoria: parte de la clave la escribe quien consulta. */
  maxEntries?: number
  /** Si el resultado sirve para guardar. Uno incompleto nunca reemplaza a uno completo ni va al almacén. */
  isComplete?: (data: T) => boolean
  retryMs?: number
  /**
   * El último valor completo, aunque tenga más de `keepMs`, cuando el cálculo falla y `when` acepta la falla.
   * `report` recibe la falla: el visitante no la ve, pero no se pierde.
   * Sin esto, una base lenta por un minuto era un error para una ficha que se calculó el día anterior.
   */
  rescue?: { maxAgeMs: number, when: (error: unknown) => boolean, report: (error: unknown) => void } | undefined
  store: () => CacheStore
}

export function createSharedCache<T>({
  prefix, freshMs, keepMs, maxEntries = 200, isComplete = () => true, retryMs = RETRY_MS, rescue, store,
}: SharedCacheOptions<T>) {
  const storeMs = Math.max(keepMs, rescue?.maxAgeMs ?? 0)
  /** `dueAt`: desde cuándo se recalcula por detrás. */
  const memory = new Map<string, CacheEntry<T> & { dueAt: number }>()
  const inFlight = new Map<string, Promise<CacheEntry<T>>>()

  function remember(key: string, { data, at }: CacheEntry<T>, dueAt = at + freshMs): void {
    memory.delete(key)
    memory.set(key, { data, at, dueAt })
    if (memory.size > maxEntries) memory.delete(memory.keys().next().value!)
  }

  /**
   * La memoria tiene el mismo tope que el almacén. Sin él, un worker entregaba durante días la cifra de
   * una página poco visitada, aunque otro worker ya la hubiera recalculado. `dueAt` respeta la espera de
   * `retryMs` después de un cálculo cortado.
   */
  const isTooOld = ({ at, dueAt }: { at: number, dueAt: number }) => Date.now() >= dueAt && Date.now() - at > keepMs

  const storeKey = (key: string) => `${prefix}:${encodeURIComponent(key)}`

  /** El almacén es una mejora, no una dependencia: sin Redis se calcula y se sigue. */
  async function readStore(key: string): Promise<CacheEntry<T> | null> {
    try {
      const entry = await store().getItem(storeKey(key)) as CacheEntry<T> | null
      return entry && typeof entry.at === 'number' && 'data' in entry && isComplete(entry.data) ? entry : null
    }
    catch (error) {
      console.warn(`[shared-cache] no se pudo leer ${prefix}:`, (error as Error).message)
      return null
    }
  }

  /** Un solo cálculo por clave a la vez: los pedidos que llegan mientras tanto esperan el mismo. */
  function refresh(key: string, compute: () => Promise<T>): Promise<CacheEntry<T>> {
    const running = inFlight.get(key)
    if (running) return running

    const run = (async () => {
      const entry = { data: await compute(), at: Date.now() }
      if (!isComplete(entry.data)) {
        const last = memory.get(key)
        const best = last && isComplete(last.data) ? last : entry
        remember(key, best, Date.now() + retryMs)
        return best
      }
      remember(key, entry)
      await store().setItem(storeKey(key), entry, { ttl: Math.round(storeMs / 1000) }).catch((error: Error) => {
        console.warn(`[shared-cache] no se pudo guardar ${prefix}:`, error.message)
      })
      return entry
    })().finally(() => inFlight.delete(key))

    inFlight.set(key, run)
    return run
  }

  return async function get(key: string, compute: () => Promise<T>): Promise<CacheEntry<T> & { cached: boolean }> {
    let hit = memory.get(key)
    let last: CacheEntry<T> | undefined = hit && isComplete(hit.data) ? hit : undefined
    if (!hit || isTooOld(hit)) {
      const stored = await readStore(key)
      if (stored && Date.now() - stored.at <= keepMs) remember(key, stored)
      if (stored && stored.at > (last?.at ?? 0)) last = stored
      hit = memory.get(key)
    }
    if (!hit || isTooOld(hit)) {
      try {
        const { data, at } = await refresh(key, compute)
        return { data, at, cached: false }
      }
      catch (error) {
        if (!rescue || !last || Date.now() - last.at > rescue.maxAgeMs || !rescue.when(error)) throw error
        rescue.report(error)
        remember(key, last, Date.now() + retryMs)
        return { data: last.data, at: last.at, cached: true }
      }
    }

    if (Date.now() >= hit.dueAt) {
      refresh(key, compute).catch((error: Error) => {
        console.warn(`[shared-cache] no se pudo refrescar ${prefix}:`, error.message)
      })
    }
    return { data: hit.data, at: hit.at, cached: true }
  }
}
