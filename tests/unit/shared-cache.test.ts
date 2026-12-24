/** El caché compartido: nadie espera un refresco, y un worker nuevo no empieza de cero. */
import assert from 'node:assert/strict'
import { createSharedCache, type CacheStore } from '../../app/server/utils/shared-cache'

const tick = () => new Promise(done => setTimeout(done, 5))

function memoryStore(): CacheStore & { data: Map<string, unknown>, ttl?: number | undefined } {
  const data = new Map<string, unknown>()
  const self = {
    data,
    ttl: undefined as number | undefined,
    getItem: async (key: string) => data.get(key) ?? null,
    setItem: async (key: string, value: unknown, options?: { ttl?: number }) => {
      data.set(key, value)
      self.ttl = options?.ttl
    },
  }
  return self
}

async function main(): Promise<void> {
  const store = memoryStore()
  const make = (freshMs = 60_000, from: () => CacheStore = () => store) =>
    createSharedCache<number>({ prefix: 'p:v1', freshMs, keepMs: 7_000, maxEntries: 2, store: from })

  // Dos pedidos juntos en frío hacen un solo cálculo.
  let runs = 0
  const compute = async () => {
    runs += 1
    await tick()
    return runs
  }
  const first = make()
  const [a, b] = await Promise.all([first('k', compute), first('k', compute)])
  assert.equal(runs, 1)
  assert.deepEqual([a.data, a.cached, b.data], [1, false, 1])
  assert.equal(store.ttl, 7)

  // Un worker nuevo (otro deploy) toma el valor del almacén y no calcula.
  const second = make()
  const reused = await second('k', compute)
  assert.deepEqual([reused.data, reused.cached, runs], [1, true, 1])

  // Vencido: entrega lo viejo enseguida y refresca por detrás.
  const stale = make(0)
  assert.equal((await stale('k', compute)).data, 1)
  await tick()
  await tick()
  assert.equal(runs, 2)
  assert.equal((await stale('k', async () => 99)).data, 2)

  // Sin Redis calcula igual.
  const broken: CacheStore = {
    getItem: async () => { throw new Error('ECONNREFUSED') },
    setItem: async () => { throw new Error('ECONNREFUSED') },
  }
  const warn = console.warn
  console.warn = () => {}
  assert.equal((await make(60_000, () => broken)('x', async () => 7)).data, 7)

  // Un cálculo que falla sube el error y no queda trabado.
  const flaky = make()
  await assert.rejects(flaky('f', async () => { throw new Error('mongo') }), /mongo/)
  assert.equal((await flaky('f', async () => 5)).data, 5)
  console.warn = warn

  // La memoria tiene tope: la clave más vieja sale y vuelve a buscarse en el almacén.
  const small = make()
  for (const key of ['1', '2', '3']) await small(key, async () => Number(key))
  store.data.clear()
  assert.equal((await small('1', async () => 100)).data, 100, 'la primera ya no estaba en memoria')
  assert.equal((await small('3', async () => 100)).data, 3, 'la última sí')

  console.log('shared-cache.test OK')
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
