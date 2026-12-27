/**
 * Los filtros que el sitio enlaza tienen un índice que empieza por su campo.
 * El 25-12-2026 `category` no lo tenía: `/contracts?category=…` tardaba 19 s y el resumen venía vacío.
 * La prueba compara los filtros con `INDEX_SPECS`: no necesita Mongo.
 */
import assert from 'node:assert/strict'
import { buildContractFilters } from '../../app/server/api/contracts/index.get'
import { INDEX_SPECS } from '../../scripts/ensure-indexes'

/** Lo que pide cada enlace del sitio, con un valor de ejemplo. */
const FILTERS: Record<string, string> = {
  category: 'CONFECCION DE VINILO DECORATIVO',
  categoryId: '8172',
  buyers: 'Dirección General de la Salud',
  buyerIds: '29-76',
  suppliers: 'SEBAMEL S A',
  supplierIds: 'R/211601480013',
  tag: 'award',
  year: '2025',
  ocids: 'ocds-yfs5dr-1125111',
}

const leading = new Set(INDEX_SPECS.map(spec => Object.keys(spec.key)[0]))

for (const [param, value] of Object.entries(FILTERS)) {
  const { and } = buildContractFilters({ [param]: value })
  assert.equal(and.length, 1, `${param}: se esperaba una sola cláusula`)
  const field = Object.keys(and[0]!)[0]!
  assert.ok(leading.has(field), `${param}: ningún índice de INDEX_SPECS empieza por ${field}`)
}

/** Los pares que el sitio enlaza juntos. Con un índice por campo suelto, Mongo lee de más y descarta. */
const PAIRS: Record<string, string>[] = [
  { categoryId: FILTERS.categoryId!, buyerIds: FILTERS.buyerIds! },
  { categoryId: FILTERS.categoryId!, buyers: FILTERS.buyers! },
]
for (const pair of PAIRS) {
  const fields = buildContractFilters(pair).and.map(clause => Object.keys(clause)[0]!).sort()
  const served = INDEX_SPECS.some((spec) => {
    const keys = Object.keys(spec.key)
    return keys.slice(0, 2).sort().join() === fields.join() && keys[2] === 'date'
  })
  assert.ok(served, `${Object.keys(pair).join(' + ')}: ningún índice cubre ${fields.join(' + ')} con el orden por fecha`)
}

console.log(`✓ ${Object.keys(FILTERS).length} filtros con índice propio`)
