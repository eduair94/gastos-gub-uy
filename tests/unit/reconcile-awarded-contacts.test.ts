import assert from 'node:assert/strict'
import { mongoose } from '../../shared/connection/database'
import { ReleaseModel } from '../../shared/models/release'
import { SupplierContactModel } from '../../shared/models/supplier_contacts'
import { AnalyticsRefresher } from '../../src/jobs/refresh-analytics'

async function main() {
  // El padrón del mes puede faltar. La compra igual consta en las adjudicaciones.
  Object.defineProperty(mongoose.connection, 'readyState', { value: 1 })
  const job = new AnalyticsRefresher()
  Object.assign(job, {
    reportExcluded: async () => {},
    refreshSupplierPatterns: async () => 0,
    refreshBuyerPatterns: async () => 0,
  })
  const winner = '220666780010'
  const other = '217463520014'
  const bare = '210000400017'
  const pending = '090176080010'
  const unknown = '160361140010'
  const marked = new Set([winner, bare, other, pending, unknown])
  const ids = ['R/' + winner + '\r\n', 'R' + winner, 'X/USA' + other, bare, 'R/' + pending, 'R' + unknown]
  Object.assign(ReleaseModel, {
    distinct: async (key: string) => {
      assert.equal(key, 'awards.suppliers.id')
      return ids
    },
    find: (filter: { tag: string, 'awards.suppliers.id': { $in: string[] } }) => {
      assert.equal(filter.tag, 'award')
      const queryIds = filter['awards.suppliers.id'].$in
      if (marked.has(winner)) assert.ok(queryIds.includes('R/' + winner + '\r\n') && queryIds.includes(bare))
      return { lean: () => [{ awards: [
        { status: 'active', suppliers: [{ id: 'R/' + winner + '\r\n' }, { id: bare }, { id: 'X/USA' + other }] },
        { status: 'pending', suppliers: [{ id: 'R/' + pending }] },
        { suppliers: [{ id: 'R' + unknown }] },
      ] }] }
    },
  })
  let writes = 0
  Object.assign(SupplierContactModel, {
    distinct: async (key: string, filter: object) => {
      assert.equal(key, 'rut')
      assert.deepEqual(filter, { neverAwarded: true })
      return [...marked]
    },
    updateMany: async (filter: object, update: object) => {
      assert.deepEqual(filter, { rut: { $in: [winner, bare] }, neverAwarded: true })
      assert.deepEqual(update, { $set: { neverAwarded: false } })
      writes++
      marked.delete(winner)
      marked.delete(bare)
      return { modifiedCount: 2 }
    },
  })

  const refresh = () => job.run({ patterns: true, dashboard: false })
  await refresh()
  assert.deepEqual([...marked], [other, pending, unknown], 'El ganador sin ficha de gasto quedó marcado sin adjudicaciones.')
  await refresh()
  assert.equal(writes, 1, 'La segunda corrida no escribe de nuevo.')
  ids.length = 0
  await assert.rejects(refresh(), /ningún RUT adjudicado/)
  assert.equal(writes, 1)
  console.log('reconcile-awarded-contacts.test OK')
}

main().catch(error => {
  console.error(error)
  process.exitCode = 1
})
