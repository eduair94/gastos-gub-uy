/**
 * Caché de un cálculo caro, en dos niveles: la memoria del worker y el Redis que comparten todos.
 *
 * Existe porque `apiCache` de las `routeRules` no alcanza: Nitro arma su clave con el código del
 * handler, así que cada deploy empieza vacío. El cálculo caro lo pagaba el primer lector: 10 s para
 * abrir `/contracts` el 24-12-2026. Esta clave no depende del build.
 *
 * Nadie espera un refresco. Un valor vencido se entrega igual y se recalcula por detrás.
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

interface SharedCacheOptions {
  /** Prefijo de las claves en el almacén. Cambialo si cambia la forma del dato guardado. */
  prefix: string
  /** Pasado este tiempo el valor se entrega y se recalcula por detrás. */
  freshMs: number
  /** Cuánto vive en el almacén compartido. */
  keepMs: number
  /** Tope de claves en memoria: parte de la clave la escribe quien consulta. */
  maxEntries?: number
  store: () => CacheStore
}

export function createSharedCache<T>({ prefix, freshMs, keepMs, maxEntries = 200, store }: SharedCacheOptions) {
  const memory = new Map<string, CacheEntry<T>>()
  const inFlight = new Map<string, Promise<CacheEntry<T>>>()

  function remember(key: string, entry: CacheEntry<T>): void {
    memory.delete(key)
    memory.set(key, entry)
    if (memory.size > maxEntries) memory.delete(memory.keys().next().value!)
  }

  const storeKey = (key: string) => `${prefix}:${encodeURIComponent(key)}`

  /** El almacén es una mejora, no una dependencia: sin Redis se calcula y se sigue. */
  async function readStore(key: string): Promise<CacheEntry<T> | null> {
    try {
      const entry = await store().getItem(storeKey(key)) as CacheEntry<T> | null
      return entry && typeof entry.at === 'number' && 'data' in entry ? entry : null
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
      remember(key, entry)
      await store().setItem(storeKey(key), entry, { ttl: Math.round(keepMs / 1000) }).catch((error: Error) => {
        console.warn(`[shared-cache] no se pudo guardar ${prefix}:`, error.message)
      })
      return entry
    })().finally(() => inFlight.delete(key))

    inFlight.set(key, run)
    return run
  }

  return async function get(key: string, compute: () => Promise<T>): Promise<CacheEntry<T> & { cached: boolean }> {
    let hit = memory.get(key) ?? null
    if (!hit) {
      hit = await readStore(key)
      if (hit) remember(key, hit)
    }
    if (!hit) return { ...await refresh(key, compute), cached: false }

    if (Date.now() - hit.at >= freshMs) {
      refresh(key, compute).catch((error: Error) => {
        console.warn(`[shared-cache] no se pudo refrescar ${prefix}:`, error.message)
      })
    }
    return { ...hit, cached: true }
  }
}
