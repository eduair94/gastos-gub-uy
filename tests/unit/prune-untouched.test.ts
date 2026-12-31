/**
 * El job de proveedores borra las fichas que ya no escribe, y nunca vacía la colección.
 *
 * El 31-12-2026 había 154 fichas abandonadas. Una publicaba $2.824 millones de una compra que el job
 * excluye por imposible. Otras 94 repetían el total de la ficha vigente del mismo RUT.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pruneUntouched } from '../../src/jobs/lib/prune-untouched'

const RUN = new Date('2026-12-31T15:30:00Z')

/** Una colección de fechas de escritura que entiende sólo `{ lastUpdated: { $lt } }`. */
function collection(dates: string[]) {
  let rows = dates.map(d => new Date(d))
  const older = (filter: Record<string, unknown>) => {
    const { $lt } = filter.lastUpdated as { $lt: Date }
    return (d: Date) => d < $lt
  }
  return {
    size: () => rows.length,
    countDocuments: async (filter: Record<string, unknown>) => rows.filter(older(filter)).length,
    deleteMany: async (filter: Record<string, unknown>) => {
      const before = rows.length
      rows = rows.filter(d => !older(filter)(d))
      return { deletedCount: before - rows.length }
    },
  }
}
const fresh = (n: number) => Array.from({ length: n }, () => '2026-12-31T15:32:44Z')
const old = (n: number) => Array.from({ length: n }, () => '2026-07-18T21:32:24Z')

async function main() {
  const usual = collection([...fresh(300), ...old(1)])
  assert.deepEqual(await pruneUntouched(usual, RUN, 300), { deleted: 1, refused: 0 })
  assert.equal(usual.size(), 300)
  assert.deepEqual(await pruneUntouched(usual, RUN, 300), { deleted: 0, refused: 0 }, 'la segunda corrida no borra nada')

  // Una agregación cortada escribe pocas fichas. Las demás siguen publicadas.
  const partial = collection([...fresh(10), ...old(290)])
  assert.deepEqual(await pruneUntouched(partial, RUN, 10), { deleted: 0, refused: 290 })
  assert.equal(partial.size(), 300)
  const empty = collection(old(300))
  assert.deepEqual(await pruneUntouched(empty, RUN, 0), { deleted: 0, refused: 300 })

  // El job borra después de escribir, y sólo lo anterior al comienzo de su corrida.
  const job = readFileSync(join(__dirname, '../../src/jobs/refresh-analytics.ts'), 'utf8')
  const write = job.indexOf('SupplierPatternModel,\n      suppliers.map')
  const prune = job.indexOf('pruneUntouched(SupplierPatternModel, new Date(started), suppliers.length)')
  assert.ok(write > 0 && prune > write, 'pruneUntouched corre después de bulkUpsert')

  console.log('prune-untouched: ok')
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
