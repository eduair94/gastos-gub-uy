/**
 * Un corte por tiempo de Mongo sale como 503, con la causa para Sentry. Otra falla no cambia.
 *
 * El 29-12-2026 la ficha del boleto contestó 500 por una base lenta (GASTOS-GUB-Y).
 *
 *   npx tsx tests/unit/time-limit-503.test.ts
 */
import assert from 'node:assert/strict'
import mongoose from 'mongoose'
import listContracts from '../../app/server/api/contracts/index.get'
import { crossReferenceKey, runCrossReference } from '../../app/server/utils/cross-reference'
import { ReleaseModel } from '../../shared/models/release'

const timeLimit = Object.assign(new Error('operation exceeded time limit'), { code: 50 })
const bug = new Error('Unrecognized pipeline stage')
const fail = (error: Error) => {
  const query = { option: () => query, hint: () => query, allowDiskUse: () => query, exec: async () => { throw error }, then: (_: unknown, no: (e: Error) => void) => no(error) }
  ReleaseModel.aggregate = (() => query) as unknown as typeof ReleaseModel.aggregate
}

const saved = new Map<string, unknown>()
const reported: unknown[] = []
Object.assign(globalThis, {
  useStorage: () => ({ getItem: async (key: string) => saved.get(key) ?? null, setItem: async () => {} }),
  useNitroApp: () => ({ captureError: (error: unknown) => reported.push(error) }),
})

async function main() {
  // La prueba no toca ninguna base: la conexión y las consultas son dobles.
  Object.defineProperty(mongoose.connection, 'readyState', { value: 1 })
  ReleaseModel.countDocuments = (async () => 0) as unknown as typeof ReleaseModel.countDocuments
  console.error = () => {}

  const list = () => (listContracts as unknown as (e: unknown) => Promise<unknown>)({ path: '/api/contracts?categoryId=43576&tag=award', context: {}, node: { req: { headers: {} }, res: {} } })
  const params = { categoryId: '43576' }
  const options = { ledgerLimit: 30 }
  const cross = () => runCrossReference(params, options)

  fail(timeLimit)
  await assert.rejects(list, { statusCode: 503, cause: timeLimit })
  await assert.rejects(cross, { statusCode: 503, cause: timeLimit })
  assert.equal(reported.length, 0, 'el 503 ya lo reporta Nitro')

  fail(bug)
  await assert.rejects(list, { statusCode: 500, cause: bug })
  await assert.rejects(cross, bug)

  // Con un cruce de hace tres días, la ficha lo muestra y Sentry igual se entera.
  const last = { kpis: { total: 1, count: 1, suppliers: 1 } }
  saved.set(`cross-reference:v5:${encodeURIComponent(crossReferenceKey(params, options))}`, { data: last, at: Date.now() - 3 * 24 * 60 * 60 * 1000 })
  await assert.rejects(cross, bug)
  fail(timeLimit)
  assert.deepEqual(await cross(), last)
  assert.deepEqual(reported, [timeLimit])

  console.log('time-limit-503.test OK')
  process.exit(0)
}

main().catch((error) => {
  console.log(error)
  process.exit(1)
})
