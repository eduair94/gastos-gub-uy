import assert from 'node:assert/strict'
import { mongoose } from '../../shared/connection/database'
import { ReleaseModel, SupplierContactModel } from '../../shared/models'
import { chosenSuppliers } from '../../app/server/api/contracts/index.get'
import { seedRupeOnlyContacts } from '../../src/jobs/seed-rupe-only-contacts'
import { AnalyticsRefresher } from '../../src/jobs/refresh-analytics'
import { contactAwards, refreshContactAwards } from '../../app/server/utils/contact-awards'
import { buildContactFilter, contactExportCell, countContacts, sanitizeContact } from '../../app/server/utils/contacts'

async function main() {
  const winner = '220666780010'
  const other = '217463520014'
  const bare = '210000400017'
  const unlisted = '212345678901'
  const pending = '090176080010'
  const unknown = '160361140010'
  const marked = [winner, bare, other, pending, unknown, unlisted]
  const ids = ['R/' + winner + '\r\n', 'R' + winner, 'X/USA' + other, bare, 'R/' + pending, 'R' + unknown, 'R/' + unlisted + '\r\n']
  const row = (rut: string) => Object.freeze({ rut, supplierId: 'R/' + rut, neverAwarded: true })
  const original = row(winner)
  const corrections = new Set([original.supplierId])
  assert.equal(sanitizeContact(original, corrections).neverAwarded, false, 'La ficha pública conserva la marca errónea.')
  assert.equal(original.neverAwarded, true, 'El contacto guardado debe quedar intacto.')

  Object.defineProperty(mongoose.connection, 'readyState', { value: 1 })
  const job = new AnalyticsRefresher()
  Object.assign(job, {
    reportExcluded: async () => {},
    refreshSupplierPatterns: async () => 0,
    refreshBuyerPatterns: async () => 0,
  })
  let reads = 0
  let interrupted = false
  Object.assign(ReleaseModel, {
    distinct: async (key: string) => {
      assert.equal(key, 'awards.suppliers.id')
      reads++
      return ids
    },
    find: (filter: { tag: string, 'awards.suppliers.id': { $in: string[] } }) => {
      assert.equal(filter.tag, 'award')
      const queryIds = filter['awards.suppliers.id'].$in
      assert.ok(queryIds.includes('R/' + winner + '\r\n') && queryIds.includes(bare))
      assert.ok(!queryIds.includes('X/USA' + other))
      return { lean: async function* () {
        yield { awards: [
          { status: 'active', suppliers: [{ id: 'R/' + winner + '\r\n' }, { id: bare }, { id: 'X/USA' + other }, null] },
          { status: 'pending', suppliers: [{ id: 'R/' + pending }] },
          { status: 'cancelled', suppliers: [{ id: 'R/' + pending }] },
          { suppliers: [{ id: 'R' + unknown }] },
          null,
        ] }
        if (interrupted) throw new Error('lectura interrumpida')
        yield { awards: [{ status: 'active', suppliers: [{ id: 'R' + winner }, { id: 'R/' + unlisted + '\r\n' }] }] }
      } }
    },
  })
  Object.assign(SupplierContactModel, {
    distinct: async (key: string, filter: object) => {
      assert.equal(key, 'rut')
      assert.deepEqual(filter, { neverAwarded: true })
      return marked
    },
    find: (filter: object) => {
      assert.deepEqual(filter, { neverAwarded: true, rut: { $in: [winner, bare, unlisted] } })
      return { lean: () => [original, row(bare), row(unlisted), { ...original, supplierId: 'X/USA' + winner }] }
    },
    updateMany: () => assert.fail('La corrección no puede reescribir fichas.'),
  })

  await job.run({ patterns: true, dashboard: false })
  assert.equal(reads, 0, 'El directorio no debe bloquear la actualización de filtros ni de productos.')
  await Promise.all([refreshContactAwards(), refreshContactAwards()])
  assert.equal(reads, 1)
  const first = contactAwards()
  assert.deepEqual([...first], [original.supplierId, row(bare).supplierId, row(unlisted).supplierId])
  assert.ok(chosenSuppliers({ supplierIds: unlisted }).ids.includes('R/' + unlisted + '\r\n'))
  assert.ok(!chosenSuppliers({ supplierIds: winner }).ids.includes('R/' + winner + '\r\n'))
  assert.deepEqual(chosenSuppliers({ supplierIds: 'R/' + unlisted }).ids, ['R/' + unlisted])
  assert.equal(sanitizeContact(original).neverAwarded, false)
  const noProfile = sanitizeContact(row(bare))
  assert.equal(noProfile.neverAwarded, false)
  assert.equal(contactExportCell(noProfile, 'awarded'), 'Sí')
  for (const rut of [other, pending, unknown]) assert.equal(contactExportCell(sanitizeContact(row(rut)), 'awarded'), 'No')
  const result = await buildContactFilter({ origen: 'sin-adjudicaciones' })
  assert.ok('filter' in result)
  assert.deepEqual(result.filter, { neverAwarded: true, supplierId: { $nin: [...first] } })
  Object.assign(SupplierContactModel, {
    countDocuments: async (filter: { neverAwarded?: boolean, supplierId?: { $in: string[] } }) => {
      assert.ok(filter.neverAwarded)
      if (!filter.supplierId) return marked.length
      assert.deepEqual(filter.supplierId, { $in: [...first] })
      return 3
    },
  })
  assert.equal(await countContacts(result), 3)
  const searched = await buildContactFilter({ origen: 'sin-adjudicaciones', search: 'abc', rupeEstado: 'ACTIVO' },
    { resolveRupeSupplierIds: async () => [original.supplierId, row(pending).supplierId] })
  assert.ok('filter' in searched)
  assert.deepEqual(searched.filter.supplierId, { $in: [original.supplierId, row(pending).supplierId] })
  assert.ok((searched.filter.$and as { supplierId?: { $nin?: string[] } }[]).some(c => c.supplierId?.$nin?.includes(original.supplierId)))
  const all = await buildContactFilter({})
  assert.ok('filter' in all && (all.filter.$or as { neverAwarded?: boolean }[]).some(c => c.neverAwarded))
  await refreshContactAwards()
  assert.deepEqual(contactAwards(), first)

  interrupted = true
  await assert.rejects(refreshContactAwards(), /interrumpida/)
  assert.deepEqual(contactAwards(), first)
  // El informe mensual no puede bloquear la siembra si el cursor falla a mitad de la lectura.
  let scans = 0
  let reported = false
  Object.defineProperty(mongoose.connection, 'db', { value: {
    collection: (name: string) => {
      if (name === 'releases') return ReleaseModel
      assert.equal(name, 'rupe_registry')
      return { find: () => { scans++; return [] } }
    },
  } })
  Object.assign(mongoose, { disconnect: async () => {} })
  const logError = console.error
  try {
    console.error = (...args: unknown[]) => {
      assert.match(args.join(' '), /interrumpida/)
      reported = true
    }
    await seedRupeOnlyContacts()
    assert.ok(reported)
    assert.equal(scans, 1)
  }
  finally {
    console.error = logError
  }
  interrupted = false
  const copy = ids.splice(0)
  await assert.rejects(refreshContactAwards(), /ningún RUT adjudicado/)
  assert.deepEqual(contactAwards(), first)
  await assert.rejects(seedRupeOnlyContacts(), /ningún RUT adjudicado/)
  assert.equal(scans, 1)
  ids.push(...copy)
  marked.length = 0
  await refreshContactAwards()
  assert.equal(contactAwards().size, 0)
  assert.ok(!chosenSuppliers({ supplierIds: unlisted }).ids.includes('R/' + unlisted + '\r\n'))
  assert.equal(sanitizeContact(original, result.awards).neverAwarded, false, 'La descarga mantiene su versión hasta el final.')
  console.log('reconcile-awarded-contacts.test OK')
}

main().catch(error => {
  console.error(error)
  process.exitCode = 1
})
