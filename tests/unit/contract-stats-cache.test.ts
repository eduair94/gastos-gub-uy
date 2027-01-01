import assert from 'node:assert/strict'
import stats from '../../app/server/api/contracts/stats.get'
import { mongoose } from '../../shared/connection/database'
import { ReleaseModel } from '../../shared/models/release'

// La caché recibe miles de filtros por hora. El resumen de la portada se comparte entre todos.
const writes: { key: string, ttl: number }[] = []
Object.assign(globalThis, {
  useStorage: () => ({
    getItem: async () => null,
    setItem: async (key: string, _value: unknown, { ttl }: { ttl: number }) => {
      writes.push({ key, ttl })
    },
  }),
})

async function main() {
  Object.defineProperty(mongoose.connection, 'readyState', { value: 1 })
  ReleaseModel.aggregate = (() => Object.assign(Promise.resolve([]), {
    option: () => Promise.resolve([]),
  })) as unknown as typeof ReleaseModel.aggregate
  ReleaseModel.countDocuments = (async () => 0) as unknown as typeof ReleaseModel.countDocuments
  const read = (query: string) => stats({
    path: `/api/contracts/stats?${query}`, context: {}, node: { req: { headers: {} }, res: {} },
  } as Parameters<typeof stats>[0])

  await read('tag=award')
  await read('tag=award&categoryId=43576')
  await read('tag=award&categoryId=43576')
  assert.equal(writes.length, 2, 'El segundo pedido del mismo filtro usa la caché.')
  assert.match(writes[0]!.key, /^contract-stats-broad:/)
  assert.equal(writes[0]!.ttl, 7 * 24 * 3600)
  assert.match(writes[1]!.key, /^contract-stats:/)
  assert.equal(writes[1]!.ttl, 3600)
  console.log('contract-stats-cache.test OK')
}

main().catch(error => {
  console.error(error)
  process.exitCode = 1
})
