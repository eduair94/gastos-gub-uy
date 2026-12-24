/**
 * Un filtro por un dato del llamado no deja la lista vacía.
 *
 * El 24-12-2026 el explorador abría en «Adjudicación» y ofrecía «Tipo de procedimiento» y «Estado del
 * llamado». Ninguna adjudicación trae esos datos: elegir cualquiera tardaba 15 s y daba 0.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { buildContractFilters, toMatchDocument } from '../../app/server/api/contracts/index.get'
import { excludesTenderStages, stagesForTenderFilter } from '../../shared/utils/release-stages'

assert.equal(excludesTenderStages(['award']), true)
assert.equal(excludesTenderStages(['award', 'awardUpdate']), true)
assert.equal(excludesTenderStages(['award', 'tender']), false)
assert.equal(excludesTenderStages([]), false, 'sin etapas elegidas valen todas')

assert.deepEqual(stagesForTenderFilter(['award']), [])
assert.deepEqual(stagesForTenderFilter(['award', 'tender']), ['award', 'tender'], 'respeta la elección que sirve')

// La API contesta «nada» sin recorrer las adjudicaciones.
const impossible = JSON.stringify({ _id: { $in: [] } })
const match = (query: Record<string, unknown>) => JSON.stringify(toMatchDocument(buildContractFilters(query)))
for (const filter of [{ procurementMethodDetails: 'Compra Directa' }, { status: 'active' }, { procurementMethod: 'direct' }]) {
  assert.ok(match({ tag: 'award', ...filter }).includes(impossible))
  assert.ok(!match({ tag: 'tender', ...filter }).includes(impossible))
  assert.ok(!match(filter).includes(impossible))
}
assert.ok(!match({ tag: 'award' }).includes(impossible))

// Los dos controles pasan por el mismo camino.
const rail = readFileSync(join(__dirname, '../../app/components/FilterRail.vue'), 'utf8')
assert.match(rail, /patchTender\(\{ procurementMethodDetails: v \}\)/)
assert.match(rail, /patchTender\(\{ status: v \}\)/)
assert.match(rail, /stagesBefore = \[\.\.\.tag\]/, 'quitar el filtro devuelve la etapa que había')

console.log('release-stages: ok')
