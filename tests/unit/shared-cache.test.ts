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

  // Un resultado incompleto se entrega, no se guarda y no pisa al último completo.
  const partialStore = memoryStore()
  const strict = (freshMs: number, retryMs: number) => createSharedCache<number | null>({
    prefix: 'q:v1', freshMs, retryMs, keepMs: 7_000, isComplete: value => value !== null, store: () => partialStore,
  })
  const cold = strict(60_000, 0)
  assert.deepEqual((await cold('m', async () => null)).data, null)
  assert.equal(partialStore.data.size, 0, 'un cálculo cortado no va al almacén')
  await cold('m', async () => 8)
  await tick()
  assert.equal((await cold('m', async () => 9)).data, 8, 'el reintento lo reemplaza')
  await tick()

  const expired = strict(0, 60_000)
  assert.equal((await expired('m', async () => null)).data, 8)
  await tick()
  assert.equal((await expired('m', async () => 10)).data, 8, 'el corte no borra el valor completo')
  await tick()
  assert.equal((await expired('m', async () => 11)).data, 8, 'y no se reintenta antes de `retryMs`')

  // Lo que otra versión guardó incompleto se ignora.
  partialStore.data.set('q:v1:viejo', { data: null, at: Date.now() })
  assert.equal((await strict(60_000, 60_000)('viejo', async () => 12)).data, 12)

  // Pasado `keepMs` la memoria no alcanza: toma lo que otro worker recalculó, o calcula de nuevo.
  const shared = memoryStore()
  const worker = () => createSharedCache<number>({ prefix: 'e:v1', freshMs: 0, keepMs: 40, store: () => shared })
  const idle = worker()
  assert.equal((await idle('d', async () => 1)).data, 1)
  await new Promise(done => setTimeout(done, 60))
  shared.data.set('e:v1:d', { data: 2, at: Date.now() })
  assert.equal((await idle('d', async () => 3)).data, 2, 'gana el valor nuevo del almacén')
  await new Promise(done => setTimeout(done, 60))
  assert.equal((await idle('d', async () => 4)).data, 4, 'sin valor reciente en ningún lado se calcula')

  // Mongo corta el cálculo y el último valor tiene más de `keepMs`: con `rescue` se entrega ese valor.
  const old = memoryStore()
  const timedOut = async (): Promise<number> => { throw new Error('time limit') }
  const saved = (ageMs: number) => old.data.set('r:v1:k', { data: 5, at: Date.now() - ageMs })
  const reported: unknown[] = []
  const rescued = () => createSharedCache<number>({
    prefix: 'r:v1', freshMs: 10, keepMs: 1_000, store: () => old,
    rescue: { maxAgeMs: 10_000, when: error => (error as Error).message === 'time limit', report: error => reported.push(error) },
  })
  saved(5_000)
  const saver = rescued()
  assert.deepEqual((await saver('k', timedOut)).data, 5)
  assert.equal((await saver('k', async () => 6)).data, 5, 'no insiste con la base antes de `retryMs`')
  saved(5_000)
  await assert.rejects(rescued()('k', async () => { throw new Error('bug') }), /bug/, 'otra falla no se tapa')
  saved(11_000)
  await assert.rejects(rescued()('k', timedOut), /time limit/, 'un valor más viejo que `maxAgeMs` no sirve')
  saved(5_000)
  assert.equal((await rescued()('k', async () => 7)).data, 7, 'si el cálculo anda, gana el valor nuevo')
  assert.equal(old.ttl, 10, 'el almacén lo guarda hasta `maxAgeMs`')
  assert.equal(reported.length, 1, 'la falla que no vio el visitante se reporta una vez')

  console.log('shared-cache.test OK')
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
