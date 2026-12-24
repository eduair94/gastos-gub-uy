import { createError, defineEventHandler, getQuery } from 'h3'
import type { PipelineStage } from 'mongoose'
import { ReleaseModel } from '../../../../shared/models/release'
import { MAX_PLAUSIBLE_RELEASE_UYU } from '../../../../shared/utils/plausible-amount'
import { connectToDatabase, mongoose } from '../../utils/database'
import { FilterDataModel } from '../../utils/models'
import { toArray } from '../../utils/query'
import { applySearchPlan, buildContractFilters, toMatchDocument } from './index.get'

/**
 * Summary statistics for the current filter set, powering the explorer's
 * result-summary strip.
 *
 * Accepts exactly the same filter params as `contracts/index.get.ts` — the
 * match is built by the same function, so the strip always describes the same
 * contracts as the list beneath it.
 *
 * ## Why the unbounded case does NOT serve the precomputed collections
 *
 * The brief suggested short-circuiting to `dashboard_metrics` / `spending_trends`
 * when no filters are applied. Profiling the live DB shows those collections
 * are computed on a *different basis* than a live sum over `releases`, not
 * merely stale (last run 2025-08-07):
 *
 *   dashboard_metrics.totalSpending  303,899,499,422  vs live 30,955,068,167,505  (~102x)
 *   dashboard_metrics.totalContracts       1,890,561  vs live      2,171,928
 *   spending_trends 2024 count                381,889  vs live        172,962      (~2.2x)
 *   spending_trends 2024 value         61,826,073,321  vs live   609,352,628,373   (~9.9x)
 *
 * (`spending_trends.totalCount` sums to 3,567,778 — more than the 2,171,928
 * documents in the collection — so it counts awards/items, not releases.)
 *
 * Serving those numbers unfiltered while serving live sums the moment any
 * filter is applied would make the UI's headline value jump ~100x on the first
 * click. That is worse than showing nothing. So the unbounded branch returns
 * only what it can state honestly and cheaply:
 *
 *   - count   -> estimatedDocumentCount() (accurate, ~175ms, no scan)
 *   - byYear  -> per-year counts from `filter_data` (2024: 173,002 vs live
 *                172,962 — within 0.02%), with value: null
 *   - value aggregates -> null, flagged via meta.unbounded
 *
 * The moment a single filter is applied, everything is computed live from one
 * consistent basis. Measured: a full facet over sourceYear=2024 (172,962 docs)
 * takes ~2.9s; the same facet unbounded takes ~7.9s, which is why it is not
 * served.
 *
 * ## Median
 *
 * Dropped (always null). This deployment is MongoDB 4.4.30 — the `$percentile`
 * accumulator needs 7.0+, and the only alternative is sorting the whole matched
 * set, which the brief explicitly rules out.
 */

const MAX_TIME_MS = 10000

interface StatsBucket { year: number, count: number, value: number | null }
interface NamedBucket { name: string, value: number, count: number }

/**
 * Un registro desde `MAX_PLAUSIBLE_RELEASE_UYU` es un error de carga, no un gasto. Ninguna suma de
 * este endpoint lo incluye. La respuesta lo informa aparte en `excluded`, y la página lo muestra:
 * nunca lo descartes sin decirlo.
 *
 * El 24-12-2026 el total de 2024 era $ 609.315 M y un solo registro ponía más de la mitad. La ficha
 * de ese contrato ya decía que los totales del sitio no lo suman.
 *
 * Measured on the live data: 13 releases report >= 1e11 UYU and between
 * them account for 92.8% of the entire 30.9-trillion sum; the top 3
 * alone are 86%. They are arithmetic artefacts, not spending — e.g.
 * `adjudicacion-1318822` multiplies a 519,788.85 USD unit price by a
 * quantity of 1,200,007 ("ARRENDAMIENTO EQUIPOS DE GENERACION"), giving
 * 623 billion USD, roughly eight times Uruguay's GDP, for one contract.
 * The corrupt figure is the *quantity*, which comes from the source.
 */
const isExcluded = { $gte: ['$amount.primaryAmount', MAX_PLAUSIBLE_RELEASE_UYU] }
/** El monto que sí se suma. `$sum` y `$avg` saltean el `null`. */
const countedAmount = { $cond: [isExcluded, null, '$amount.primaryAmount'] }

/**
 * The typical contract: the exact median, read straight off the index.
 *
 * The mean is useless on this distribution (a few records drag it by two
 * orders of magnitude) and MongoDB 4.4 has no `$percentile` — that
 * arrived in 7.0. `$sample` is the usual workaround but it only gets the
 * optimised random-cursor path when it is the FIRST stage; behind a
 * `$match` it degrades to a collection scan and blew an 8s budget here.
 *
 * Counting and then seeking to the midpoint walks
 * `amount.primaryAmount` in index order instead, which is both exact and
 * faster. The median is the figure that actually describes what the
 * state buys: half of all purchases are smaller than this.
 */
async function typicalContract(match: Record<string, unknown> = {}): Promise<number | null> {
  const m = { ...match, 'amount.primaryAmount': { $gt: 0, $lt: MAX_PLAUSIBLE_RELEASE_UYU } }

  const n = await ReleaseModel.countDocuments(m, { maxTimeMS: 6000 }).catch(() => 0)
  if (!n) return null

  const rows = await ReleaseModel
    .find(m, { 'amount.primaryAmount': 1 })
    .sort({ 'amount.primaryAmount': 1 })
    .skip(Math.floor(n / 2))
    .limit(1)
    .maxTimeMS(8000)
    .lean()
    .catch(() => null)

  const v = (rows as Array<{ amount?: { primaryAmount?: number } }> | null)?.[0]?.amount?.primaryAmount
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

/**
 * Does this filter set narrow the collection enough to total?
 *
 * These params each cut 2.2M documents down to something a `$facet` can
 * sum inside the time budget. `tag` deliberately is NOT one of them: the
 * default `tag=award` still matches 1.4M releases.
 */
const SELECTIVE_PARAMS = [
  'search', 'year', 'yearFrom', 'yearTo', 'amountFrom', 'amountTo',
  'buyers', 'buyerIds', 'suppliers', 'supplierIds',
  'procurementMethodDetails', 'procurementMethod', 'category', 'categoryId', 'minItems',
] as const

function hasParam(query: Record<string, unknown>, param: string): boolean {
  const v = query[param]
  return v !== undefined && v !== null && String(v).trim() !== ''
}

function isSelective(query: Record<string, unknown>): boolean {
  return SELECTIVE_PARAMS.some(p => hasParam(query, p))
}

/** Hay otro filtro que acota además del texto: «servicio» en 2024 sí se puede sumar. */
function narrowsBeyondSearch(query: Record<string, unknown>): boolean {
  return SELECTIVE_PARAMS.some(p => p !== 'search' && hasParam(query, p))
}

/**
 * Cache for the broad/default summaries.
 *
 * The landing view sends ONE query shape (`tag=award`) for every
 * visitor, and counting 1.4M multikey index entries costs ~10s no matter
 * how well indexed it is. That is fine to pay once an hour and absurd to
 * pay per request. Stale-while-revalidate: the first caller after expiry
 * still gets the old numbers instantly while a single refresh runs
 * behind them.
 */
const BROAD_TTL_MS = 60 * 60 * 1000
const broadCache = new Map<string, { data: unknown, at: number }>()
const broadInflight = new Set<string>()

async function cachedBroadStats(query: Record<string, unknown>, key: string) {
  const hit = broadCache.get(key)
  const fresh = hit && Date.now() - hit.at < BROAD_TTL_MS

  if (hit && !fresh && !broadInflight.has(key)) {
    // Refresh behind the reader; never make them wait for it.
    broadInflight.add(key)
    degradedStats(query)
      .then(data => broadCache.set(key, { data, at: Date.now() }))
      .catch(() => {})
      .finally(() => broadInflight.delete(key))
  }

  if (hit) return { ...(hit.data as Record<string, unknown>), meta: { ...(hit.data as any).meta, cached: true, cachedAt: hit.at } }

  const data = await degradedStats(query)
  broadCache.set(key, { data, at: Date.now() })
  return data
}

/**
 * What we can still say truthfully when the facet ran out of time.
 *
 * A filter set too broad to total is a normal state of a 2.2M-document
 * explorer, not a failure — the previous 503 blanked the whole strip to
 * "— / Sin monto", which reads as a broken site. Counts and the median
 * are index-backed and cheap, so serve those and say the sums were
 * skipped.
 */
async function degradedStats(query: Record<string, unknown>) {
  const match = toMatchDocument(buildContractFilters(query))

  const [count, yearsDoc, median] = await Promise.all([
    // null, never 0: a count that ran out of time is unknown, and «0 contratos» is a false figure.
    ReleaseModel.countDocuments(match, { maxTimeMS: 6000 }).catch(() => null),
    FilterDataModel.findOne({ type: 'years' }).select('data lastUpdated').lean(),
    typicalContract(match),
  ])

  const byYear: StatsBucket[] = ((yearsDoc?.data || []) as Array<{ value: unknown, count: number }>)
    .map(o => ({ year: Number(o.value), count: o.count, value: null }))
    .filter(o => Number.isFinite(o.year) && o.year > 2000)
    .sort((a, b) => a.year - b.year)

  return {
    count,
    totalValue: null,
    avgValue: null,
    medianValue: median,
    byYear,
    currencies: [] as Array<{ currency: string, count: number }>,
    topBuyers: [] as NamedBucket[],
    topSuppliers: [] as NamedBucket[],
    meta: {
      unbounded: true,
      degraded: true,
      note: 'Filter set too broad to total within the time budget. Count and median are exact for the filter; value aggregates need a narrower filter.',
      countSource: 'countDocuments',
      // byYear counts are for ALL stages, not this filter — say so rather
      // than let the histogram imply otherwise.
      byYearSource: 'filter_data',
      byYearScope: 'all-stages',
      byYearAsOf: yearsDoc?.lastUpdated ?? null,
      medianSource: 'exact',
      medianExcludesAbove: MAX_PLAUSIBLE_RELEASE_UYU,
    },
  }
}

/**
 * Lo que se puede decir de una búsqueda de palabras muy comunes: nada todavía.
 *
 * «servicio» está en más de medio millón de compras. El `$facet` gastaba 10 s, el respaldo otros
 * 6 s, y el resultado era un histograma de TODAS las compras puesto al lado de una búsqueda.
 * Se responde enseguida que el total es desconocido. La lista igual muestra las compras.
 */
function commonWordStats() {
  return {
    count: null,
    totalValue: null,
    avgValue: null,
    medianValue: null,
    byYear: [] as StatsBucket[],
    currencies: [] as Array<{ currency: string, count: number }>,
    topBuyers: [] as NamedBucket[],
    topSuppliers: [] as NamedBucket[],
    meta: {
      unbounded: true,
      degraded: true,
      note: 'Every word of this search is too common to total within the time budget. Add a rarer word or another filter.',
    },
  }
}

/** Unfiltered summary assembled from cheap, honest sources only. */
async function unboundedStats() {
  const [count, yearsDoc, median] = await Promise.all([
    ReleaseModel.estimatedDocumentCount(),
    FilterDataModel.findOne({ type: 'years' }).select('data lastUpdated').lean(),
    typicalContract(),
  ])

  const byYear: StatsBucket[] = ((yearsDoc?.data || []) as Array<{ value: unknown, count: number }>)
    .map(o => ({ year: Number(o.value), count: o.count, value: null }))
    .filter(o => Number.isFinite(o.year) && o.year > 2000)
    .sort((a, b) => a.year - b.year)

  return {
    count,
    totalValue: null,
    avgValue: null,
    medianValue: median,
    byYear,
    currencies: [] as Array<{ currency: string, count: number }>,
    topBuyers: [] as NamedBucket[],
    topSuppliers: [] as NamedBucket[],
    meta: {
      unbounded: true,
      // Tells the UI to prompt for a filter rather than render empty charts.
      note: 'Value aggregates require at least one filter. Unfiltered totals from the precomputed collections are on a different basis and are deliberately not served.',
      countSource: 'estimatedDocumentCount',
      byYearSource: 'filter_data',
      byYearAsOf: yearsDoc?.lastUpdated ?? null,
      medianSource: 'exact',
      medianExcludesAbove: MAX_PLAUSIBLE_RELEASE_UYU,
    },
  }
}

export default defineEventHandler(async (event) => {
  const startTime = Date.now()

  try {
    await connectToDatabase()

    if (mongoose.connection.readyState !== 1) {
      throw new Error('Database connection not ready')
    }

    const query = getQuery(event)
    const filters = buildContractFilters(query)

    // `tag` alone is not selective: the explorer's default (`tag=award`)
    // still matches 1.4M documents, and summing those cannot finish in
    // the budget. Attempting the facet anyway cost ~10s before falling
    // back, making the landing view feel broken. Detect it up front and
    // serve the cheap exact facts immediately.
    if (filters.hasFilters && !isSelective(query)) {
      const key = `broad:${toArray(query.tag).sort().join(',')}|${query.currency ?? ''}|${query.status ?? ''}|${query.hasAmount ?? ''}`
      const data = await cachedBroadStats(query, key) as Record<string, unknown>
      return {
        success: true,
        data: { ...data, meta: { ...(data.meta as object), executionTimeMs: Date.now() - startTime } },
      }
    }

    if (!filters.hasFilters) {
      const data = await unboundedStats()
      return {
        success: true,
        data: { ...data, meta: { ...data.meta, executionTimeMs: Date.now() - startTime } },
      }
    }

    // El orden por fecha es el que recorre la lista de al lado: mismo plan, mismo conjunto.
    if (await applySearchPlan(filters, 'date') && !narrowsBeyondSearch(query)) {
      const data = commonWordStats()
      return {
        success: true,
        data: { ...data, meta: { ...data.meta, executionTimeMs: Date.now() - startTime } },
      }
    }

    const match = toMatchDocument(filters)

    // A single $facet: one pass over the matched set feeds every sub-pipeline.
    const pipeline: PipelineStage[] = [
      { $match: match },
      {
        $facet: {
          // `avgValue` uses $avg, which ignores documents with no amount — it
          // is the average of contracts that HAVE a value, not totalValue/count.
          totals: [
            {
              $group: {
                _id: null,
                count: { $sum: 1 },
                totalValue: { $sum: countedAmount },
                avgValue: { $avg: countedAmount },
                excludedCount: { $sum: { $cond: [isExcluded, 1, 0] } },
                excludedValue: { $sum: { $cond: [isExcluded, '$amount.primaryAmount', 0] } },
                countWithAmount: {
                  $sum: { $cond: [{ $gt: ['$amount.primaryAmount', null] }, 1, 0] },
                },
              },
            },
          ],
          byYear: [
            { $group: { _id: '$sourceYear', count: { $sum: 1 }, value: { $sum: countedAmount } } },
            { $sort: { _id: 1 } },
          ],
          currencies: [
            { $unwind: '$amount.currencies' },
            { $group: { _id: '$amount.currencies', count: { $sum: 1 } } },
            { $sort: { count: -1 } },
            { $limit: 20 },
          ],
          topBuyers: [
            { $group: { _id: '$buyer.name', value: { $sum: countedAmount }, count: { $sum: 1 } } },
            { $sort: { value: -1 } },
            { $limit: 5 },
          ],
          // Unwinding awards x suppliers means a release with N suppliers
          // contributes its full primaryAmount to each of them — the amount is
          // stored per release, not per supplier, so it cannot be apportioned.
          // Ranking stays meaningful; the absolute values are an upper bound.
          topSuppliers: [
            { $unwind: '$awards' },
            { $unwind: '$awards.suppliers' },
            { $group: { _id: '$awards.suppliers.name', value: { $sum: countedAmount }, count: { $sum: 1 } } },
            { $sort: { value: -1 } },
            { $limit: 5 },
          ],
        },
      },
    ]

    const [[result], medianValue] = await Promise.all([
      ReleaseModel.aggregate(pipeline, {
        allowDiskUse: false,
        maxTimeMS: MAX_TIME_MS,
      }),
      typicalContract(match),
    ])

    const totals = result?.totals?.[0] || { count: 0, totalValue: 0, avgValue: null, countWithAmount: 0 }

    const byYear: StatsBucket[] = (result?.byYear || [])
      .filter((b: { _id: unknown }) => Number.isFinite(Number(b._id)))
      .map((b: { _id: unknown, count: number, value: number }) => ({
        year: Number(b._id),
        count: b.count,
        value: b.value ?? 0,
      }))

    const currencies = (result?.currencies || [])
      .filter((c: { _id: unknown }) => typeof c._id === 'string')
      .map((c: { _id: string, count: number }) => ({ currency: c._id, count: c.count }))

    const toNamed = (rows: Array<{ _id: unknown, value: number, count: number }> = []): NamedBucket[] =>
      rows
        .filter(r => typeof r._id === 'string' && r._id)
        .map(r => ({ name: r._id as string, value: r.value ?? 0, count: r.count }))

    return {
      success: true,
      data: {
        count: totals.count ?? 0,
        totalValue: totals.totalValue ?? 0,
        avgValue: totals.avgValue ?? null,
        medianValue,
        byYear,
        currencies,
        topBuyers: toNamed(result?.topBuyers),
        topSuppliers: toNamed(result?.topSuppliers),
        /** Registros con monto imposible: están en la lista y no están en las sumas. */
        excluded: { count: totals.excludedCount ?? 0, value: totals.excludedValue ?? 0 },
        meta: {
          unbounded: false,
          countWithAmount: totals.countWithAmount ?? 0,
          avgValueBasis: 'contracts with a recorded amount',
          topSuppliersValueBasis: 'upper bound; release amount is not apportioned across suppliers',
          executionTimeMs: Date.now() - startTime,
        },
      },
    }
  }
  catch (error) {
    if ((error as { statusCode?: number }).statusCode) throw error

    const message = (error as Error).message || ''

    // A filter set too broad to sum is not an error — it is a normal
    // state of a 2.2M-document explorer, and the reader still deserves a
    // count. Returning 503 blanked the whole strip to "— / Sin monto",
    // which looks like the site is broken. Degrade to the cheap, exact
    // facts instead and flag that the money aggregates were skipped.
    if (message.includes('operation exceeded time limit') || message.includes('MaxTimeMSExpired')) {
      const data = await degradedStats(getQuery(event)).catch(() => null)
      if (data) return { success: true, data }
      throw createError({
        statusCode: 503,
        statusMessage: 'Statistics timed out for this filter set - please narrow your filters',
      })
    }

    console.error('Error computing contract stats:', error)
    throw createError({
      statusCode: 500,
      cause: error,
      statusMessage: 'Failed to compute contract statistics',
    })
  }
})
