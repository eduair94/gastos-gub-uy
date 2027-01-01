import { createError, defineEventHandler, getQuery } from 'h3'
import type { PipelineStage } from 'mongoose'
import { ReleaseModel } from '../../../../shared/models/release'
import { supplierShares } from '../../../../shared/utils/award-amounts'
import { mean, medianWindow } from '../../../../shared/utils/median-window'
import { MAX_PLAUSIBLE_RELEASE_UYU } from '../../../../shared/utils/plausible-amount'
import { SPENDING_STAGES } from '../../../../shared/utils/release-stages'
import { connectToDatabase, mongoose } from '../../utils/database'
import { FilterDataModel } from '../../utils/models'
import { createSharedCache } from '../../utils/shared-cache'
import { organismRankStages, toRankedOrganisms } from '../../utils/organism-rank'
import { isTooLargeToTotal } from '../../utils/organism-search'
import { IS_IMPOSSIBLE, IS_INCOME, IS_PRICED_AMENDMENT, SPENT_AMOUNT } from '../../utils/spent-amount'
import { toArray } from '../../utils/query'
import { isTimeLimitError } from '../../utils/search-contracts'
import { applySearchPlan, buildContractFilters, chosenSuppliers, toMatchDocument, type ContractFilters } from './index.get'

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
 * Exact, never sampled. See `typicalContract` for the two read plans and their timings.
 */

const MAX_TIME_MS = 10000

interface StatsBucket { year: number, count: number, value: number | null }
interface NamedBucket { id?: string | null, name: string, value: number, count: number }

/**
 * Un registro desde `MAX_PLAUSIBLE_RELEASE_UYU` es un error de carga, no un gasto. Ninguna suma de
 * este endpoint lo incluye. La respuesta lo informa aparte en `excluded`, y la página lo muestra:
 * nunca lo descartes sin decirlo.
 *
 * El 24-12-2026 el total de 2024 era $ 609.315 M y un solo registro ponía más de la mitad. La ficha
 * de ese contrato ya decía que los totales del sitio no lo suman.
 *
 * Medido el 24-12-2026: 4 registros suman $ 621.521 M, el 27,5 % de los $ 2.257.540 M informados. El
 * mayor, `adjudicacion-1154329`, declara 850.000 unidades de alambrado a $ 461.611 cada una. El error
 * está en la cantidad y viene de la fuente. Los jobs de enmiendas y de suma global ya corrigieron el
 * resto: en julio eran 13 registros y el 92,8 %.
 */
const PLAUSIBLE_AMOUNT = { $gt: 0, $lt: MAX_PLAUSIBLE_RELEASE_UYU }

/**
 * The typical contract: the exact median.
 *
 * The mean is useless on this distribution: a few records drag it by two orders of magnitude. Half of
 * all purchases are smaller than the median, so it describes what the state buys.
 *
 * Un corte por tiempo sube al que llama: `null` significa «este filtro no tiene mediana».
 *
 * Cada camino le quita la elección a Mongo. El planificador prueba el índice por monto con filtros
 * que ese índice no acota: con `tag=award` tardaba 38 s sólo en elegir, el tope de 8 s cortaba y la
 * portada del explorador salía sin mediana. Medido el 24-12-2026 en producción:
 *   - sin filtro o por etapa y monto: recorre el índice ordenado hasta el medio, 0,4 a 0,8 s;
 *   - con otro filtro: ordena sólo lo que el filtro deja, 0,8 a 3 s (2024: 130.000 montos, 0,8 s).
 */
async function typicalContract(query: Record<string, unknown>, filters: ContractFilters): Promise<number | null> {
  // Un llamado no trae monto: de 489.088 llamados de «Compra Directa», 86 lo informan, y no son lo típico.
  if (TENDER_PARAMS.some(p => hasParam(query, p))) return null
  const { tag, hasAmount, amountFrom, amountTo } = query
  const byStageAndAmount = buildContractFilters({ tag, hasAmount, amountFrom, amountTo })
  const narrowed = Boolean(filters.text) || filters.and.length > byStageAndAmount.and.length
  if (narrowed) return medianOfMatch(toMatchDocument(filters))
  return medianByWalk({ tag, amountFrom, amountTo }).catch((error: Error) => {
    // Una base sin los índices de scripts/ensure-indexes.ts rechaza el `hint`. Es chica: se ordena.
    if (!/hint/.test(error.message)) throw error
    return medianOfMatch(toMatchDocument(filters))
  })
}

/**
 * Recorre el índice por etapa y monto. Un monto positivo ya implica `hasAmount`, y repetirlo obliga a leer
 * cada compra. Sin etapa pedida nombra las que suman, así un ajuste no cuenta dos veces: 2 s en producción.
 */
async function medianByWalk(query: Record<string, unknown>): Promise<number | null> {
  const asked = toArray(query.tag)
  const tag = (asked.length ? asked : SPENDING_STAGES).filter(stage => stage !== 'awardUpdate')
  if (!tag.length) return null
  const { and } = buildContractFilters({ ...query, tag })
  const match = { $and: [...and, { 'amount.primaryAmount': PLAUSIBLE_AMOUNT }] }
  const hint = 'tag_1_amount.primaryAmount_-1'

  const n = await ReleaseModel.countDocuments(match, { maxTimeMS: 6000, hint })
  if (!n) return null

  const { skip, limit } = medianWindow(n)
  const rows = await ReleaseModel
    .find(match, { 'amount.primaryAmount': 1 })
    .sort({ 'amount.primaryAmount': 1 })
    .skip(skip)
    .limit(limit)
    .hint(hint)
    .maxTimeMS(8000)
    .lean<Array<{ amount: { primaryAmount: number } }>>()
  return mean(rows.map(row => row.amount.primaryAmount))
}

/** Ordena los montos que el filtro deja. El campo calculado impide que Mongo use el índice por monto. */
async function medianOfMatch(match: Record<string, unknown>): Promise<number | null> {
  const amounts: PipelineStage[] = [
    { $match: match },
    { $project: { _id: 0, amount: SPENT_AMOUNT } },
    { $match: { amount: { $gt: 0 } } },
  ]
  const run = <T>(stages: PipelineStage[]) =>
    ReleaseModel.aggregate<T>([...amounts, ...stages]).option({ maxTimeMS: 8000, allowDiskUse: true })

  const [total] = await run<{ n: number }>([{ $count: 'n' }])
  if (!total) return null
  const { skip, limit } = medianWindow(total.n)
  const rows = await run<{ amount: number }>([{ $sort: { amount: 1 } }, { $skip: skip }, { $limit: limit }])
  return mean(rows.map(row => row.amount))
}

/**
 * Does this filter set narrow the collection enough to total?
 *
 * These params each cut 2.2M documents down to something a `$facet` can
 * sum inside the time budget. `tag` deliberately is NOT one of them: the
 * default `tag=award` still matches 1.4M releases. Tampoco los datos del llamado: «Compra Directa»
 * son 489.088 llamados sin monto, y sumarlos tardaba 9,8 s de un tope de 10.
 */
const SELECTIVE_PARAMS = [
  'search', 'year', 'yearFrom', 'yearTo', 'amountFrom', 'amountTo',
  'buyers', 'buyerIds', 'suppliers', 'supplierIds',
  'category', 'categoryId', 'minItems', 'hasReiteracion', 'ocids',
] as const

/** Los filtros por un dato que sólo traen los llamados. Ver shared/utils/release-stages.ts. */
const TENDER_PARAMS = ['status', 'procurementMethod', 'procurementMethodDetails'] as const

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

interface ContractStats {
  count: number | null
  totalValue: number | null
  avgValue: number | null
  medianValue: number | null
  byYear: StatsBucket[]
  currencies: Array<{ currency: string, count: number }>
  topBuyers: NamedBucket[]
  topSuppliers: NamedBucket[]
  /** Con un filtro por proveedor: lo que ganó ese proveedor dentro de esas compras. */
  supplierShare?: { totalValue: number, byYear: StatsBucket[], topBuyers: NamedBucket[] }
  excluded?: { count: number, value: number }
  income?: { count: number, value: number }
  amendments?: { count: number, value: number }
  /** `complete: false`: un cálculo no llegó a tiempo. Ese resultado se entrega y nunca se guarda. */
  meta: { unbounded: boolean, complete: boolean } & Record<string, unknown>
}

/**
 * La caché del resumen vive acá y no en las `routeRules`: Nitro guarda toda respuesta 200, y una sin
 * mediana por falta de tiempo quedaba 5 minutos fija y hasta un día como respaldo.
 */
const cacheOptions = {
  // Una entrada guardada antes de este campo no lo trae: se recalcula una vez.
  isComplete: (data: ContractStats) => data.meta.complete === true,
  store: () => useStorage('apiCache'),
}

/**
 * Sin filtro que acote. La portada pide UNA forma (`tag=award`) para todos los visitantes, y contar
 * 1,4 M de compras cuesta segundos con cualquier índice.
 */
const broadStats = createSharedCache<ContractStats>({
  ...cacheOptions, prefix: 'contract-stats-broad:v4', freshMs: 60 * 60 * 1000, keepMs: 7 * 24 * 60 * 60 * 1000,
})

/**
 * En Redis, 44.305 resúmenes ocupaban 85 MB. Los de la última hora ocupaban 12 MB.
 * Si Redis se llena, las investigaciones pueden perder su respaldo. Un filtro lento se reintenta cada 2 minutos.
 */
const filteredStats = createSharedCache<ContractStats>({
  ...cacheOptions, prefix: 'contract-stats:v5', freshMs: 5 * 60 * 1000, keepMs: 60 * 60 * 1000, retryMs: 2 * 60 * 1000,
})

/**
 * La clave es el filtro que corre, no los parámetros que lo piden. Con los parámetros, `hasReiteracion`
 * y `hasAmount=true,` compartían cifras con otra vista. JSON vacía una regex: se escribe entera, y como objeto para no
 * confundirla con un nombre que diga lo mismo.
 */
function cacheKey(filters: ContractFilters): string {
  const clauses = JSON.stringify(filters.and, (_key, value) => value instanceof RegExp ? { regex: String(value) } : value)
  // El mismo texto entre comillas cuenta otras compras: no nombra a un organismo.
  return filters.searchPhrase && filters.searchLiteral ? `${clauses}|texto` : clauses
}

/** Un cálculo que no llegó a tiempo es desconocido. Cualquier otra falla se propaga. */
function nullOnTimeLimit(error: unknown): null {
  if (isTimeLimitError(error)) return null
  throw error
}

/** Los años de un conteo, en orden. Descarta las compras sin año legible. */
function countsByYear(rows: Array<{ _id: unknown, count: number }>): StatsBucket[] {
  return rows
    .map(o => ({ year: Number(o._id), count: o.count, value: null }))
    .filter(o => Number.isFinite(o.year) && o.year > 2000)
    .sort((a, b) => a.year - b.year)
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
async function degradedStats(query: Record<string, unknown>, filters: ContractFilters): Promise<ContractStats> {
  const match = toMatchDocument(filters)
  let complete = true
  const incompleteOnTimeLimit = (error: unknown): null => {
    complete = false
    return nullOnTimeLimit(error)
  }

  const [years, counted, median] = await Promise.all([
    // El histograma cuenta este filtro. Antes salía de `filter_data` y sumaba 2,24 M de publicaciones
    // al lado de «1.448.499 contratos». Medido: 1,2 a 2,2 s.
    ReleaseModel.aggregate<{ _id: number | null, count: number }>([
      { $match: match },
      { $group: { _id: '$sourceYear', count: { $sum: 1 } } },
    ]).option({ maxTimeMS: 8000 }).catch(incompleteOnTimeLimit),
    // El conteo solo es más barato y sobrevive cuando el histograma no llega.
    ReleaseModel.countDocuments(match, { maxTimeMS: 6000 }).catch(nullOnTimeLimit),
    typicalContract(query, filters).catch(incompleteOnTimeLimit),
  ])

  return {
    // null, never 0: a count that ran out of time is unknown, and «0 contratos» is a false figure.
    count: years ? years.reduce((sum, y) => sum + y.count, 0) : counted,
    totalValue: null,
    avgValue: null,
    medianValue: median,
    byYear: countsByYear(years ?? []),
    currencies: [],
    topBuyers: [],
    topSuppliers: [],
    meta: {
      unbounded: true,
      degraded: true,
      complete,
      note: 'Filter set too broad to total within the time budget. Count, byYear counts and median are exact for the filter; value aggregates need a narrower filter.',
      countSource: 'releases',
      medianSource: 'exact',
      medianExcludesAbove: MAX_PLAUSIBLE_RELEASE_UYU,
    },
  }
}

/**
 * Lo que se puede decir de una búsqueda que no se alcanza a sumar: nada todavía.
 *
 * «servicio» está en más de medio millón de compras. El `$facet` gastaba 10 s, el respaldo otros
 * 6 s, y el resultado era un histograma de TODAS las compras puesto al lado de una búsqueda.
 * Se responde enseguida que el total es desconocido. La lista igual muestra las compras.
 */
function unknownStats(note: string): ContractStats {
  return {
    count: null,
    totalValue: null,
    avgValue: null,
    medianValue: null,
    byYear: [],
    currencies: [],
    topBuyers: [],
    topSuppliers: [],
    meta: {
      unbounded: true,
      degraded: true,
      // Una palabra también cuenta como común cuando Mongo no llegó a contarla.
      complete: false,
      note,
    },
  }
}

/** Unfiltered summary assembled from cheap, honest sources only. */
async function unboundedStats(): Promise<ContractStats> {
  let complete = true
  const [count, yearsDoc, median] = await Promise.all([
    ReleaseModel.estimatedDocumentCount(),
    FilterDataModel.findOne({ type: 'years' }).select('data lastUpdated').lean(),
    typicalContract({}, buildContractFilters({})).catch((error) => {
      complete = false
      return nullOnTimeLimit(error)
    }),
  ])

  const byYear = countsByYear(((yearsDoc?.data || []) as Array<{ value: unknown, count: number }>)
    .map(o => ({ _id: o.value, count: o.count })))

  return {
    count,
    totalValue: null,
    avgValue: null,
    medianValue: median,
    byYear,
    currencies: [],
    topBuyers: [],
    topSuppliers: [],
    meta: {
      unbounded: true,
      complete,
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

/**
 * Lo que ganaron los proveedores del filtro dentro de cada compra, o `null` si no hay ese filtro.
 *
 * El total de una compra compartida incluye lo que ganaron otros. El 24-12-2026 la ficha de una
 * empresa mostraba $ 39 millones vendidos a Bomberos, y su parte eran $ 2.400.
 */
function ownShare(query: Record<string, unknown>): unknown | null {
  const { ids, names } = chosenSuppliers(query)
  // Un nombre con comodín no se puede comparar por igualdad.
  if ((!ids.length && !names.length) || names.some(name => name.includes('*'))) return null
  return {
    $sum: {
      $map: {
        input: {
          $filter: {
            input: supplierShares(SPENT_AMOUNT),
            as: 'share',
            // `$literal`: un id que empieza con `$` se evalúa como expresión.
            cond: { $or: [{ $in: ['$$share.id', { $literal: ids }] }, { $in: ['$$share.name', { $literal: names }] }] },
          },
        },
        as: 'own',
        in: '$$own.value',
      },
    },
  }
}

function ownShareFacets(own: unknown): Record<string, PipelineStage.FacetPipelineStage[]> {
  const project = { $project: { sourceYear: 1, buyer: 1, own } } as PipelineStage.FacetPipelineStage
  return {
    ownByYear: [
      project,
      { $group: { _id: '$sourceYear', count: { $sum: 1 }, value: { $sum: '$own' } } },
      { $sort: { _id: 1 } },
    ],
    ownBuyers: [project, ...organismRankStages('$own', 5) as PipelineStage.FacetPipelineStage[]],
  }
}

/** El resumen de un filtro que acota: todo sale de la misma lectura. */
async function summarize(query: Record<string, unknown>, filters: ContractFilters): Promise<ContractStats> {
  // El orden por fecha es el que recorre la lista de al lado: mismo plan, mismo conjunto.
  const { walkWord, organism } = await applySearchPlan(filters, 'date')
  if (!narrowsBeyondSearch(query)) {
    if (walkWord) return unknownStats('Every word of this search is too common to total within the time budget. Add a rarer word or another filter.')
    if (organism && await isTooLargeToTotal(organism.ids)) {
      return unknownStats('This organism has too many purchases to total within the time budget. Add a year or another filter.')
    }
  }

  const match = toMatchDocument(filters)
  const own = ownShare(query)

  // A single $facet: one pass over the matched set feeds every sub-pipeline.
  const pipeline: PipelineStage[] = [
    { $match: match },
    {
      $facet: {
        // `avgValue` promedia sólo los registros que suman: SPENT_AMOUNT da null en el resto.
        totals: [
          {
            $group: {
              _id: null,
              count: { $sum: 1 },
              totalValue: { $sum: SPENT_AMOUNT },
              avgValue: { $avg: SPENT_AMOUNT },
              excludedCount: { $sum: { $cond: [IS_IMPOSSIBLE, 1, 0] } },
              excludedValue: { $sum: { $cond: [IS_IMPOSSIBLE, '$amount.primaryAmount', 0] } },
              incomeCount: { $sum: { $cond: [IS_INCOME, 1, 0] } },
              incomeValue: { $sum: { $cond: [IS_INCOME, '$amount.primaryAmount', 0] } },
              amendmentCount: { $sum: { $cond: [IS_PRICED_AMENDMENT, 1, 0] } },
              amendmentValue: { $sum: { $cond: [IS_PRICED_AMENDMENT, '$amount.primaryAmount', 0] } },
              // Los que entran en `avgValue`: el promedio y su denominador salen de la misma regla.
              countWithAmount: { $sum: { $cond: [{ $isNumber: SPENT_AMOUNT }, 1, 0] } },
            },
          },
        ],
        byYear: [
          { $group: { _id: '$sourceYear', count: { $sum: 1 }, value: { $sum: SPENT_AMOUNT } } },
          { $sort: { _id: 1 } },
        ],
        currencies: [
          { $unwind: '$amount.currencies' },
          { $group: { _id: '$amount.currencies', count: { $sum: 1 } } },
          { $sort: { count: -1 } },
          { $limit: 20 },
        ],
        topBuyers: organismRankStages(SPENT_AMOUNT, 5) as PipelineStage.FacetPipelineStage[],
        // Cada proveedor suma lo que ganó, no la compra entera.
        topSuppliers: [
          { $project: { share: supplierShares(SPENT_AMOUNT) } },
          { $unwind: '$share' },
          { $group: { _id: '$share.name', value: { $sum: '$share.value' }, count: { $sum: 1 } } },
          { $sort: { value: -1 } },
          { $limit: 5 },
        ],
        ...(own ? ownShareFacets(own) : {}),
      },
    },
  ]

  let complete = true
  const [[result], medianValue] = await Promise.all([
    ReleaseModel.aggregate(pipeline, {
      allowDiskUse: false,
      maxTimeMS: MAX_TIME_MS,
    }),
    typicalContract(query, filters).catch((error) => {
      complete = false
      return nullOnTimeLimit(error)
    }),
  ])

  const totals = result?.totals?.[0] || { count: 0, totalValue: 0, avgValue: null, countWithAmount: 0 }

  const toYears = (rows: Array<{ _id: unknown, count: number, value: number }> = []): StatsBucket[] => rows
    .filter(b => Number.isFinite(Number(b._id)))
    .map(b => ({ year: Number(b._id), count: b.count, value: b.value ?? 0 }))
  const ownByYear = toYears(result?.ownByYear)

  const currencies = (result?.currencies || [])
    .filter((c: { _id: unknown }) => typeof c._id === 'string')
    .map((c: { _id: string, count: number }) => ({ currency: c._id, count: c.count }))

  const toNamed = (rows: Array<{ _id: unknown, value: number, count: number }> = []): NamedBucket[] =>
    rows
      .filter(r => typeof r._id === 'string' && r._id)
      .map(r => ({ name: r._id as string, value: r.value ?? 0, count: r.count }))

  return {
    count: totals.count ?? 0,
    totalValue: totals.totalValue ?? 0,
    avgValue: totals.avgValue ?? null,
    medianValue,
    byYear: toYears(result?.byYear),
    currencies,
    topBuyers: toRankedOrganisms(result?.topBuyers),
    topSuppliers: toNamed(result?.topSuppliers),
    ...(own
      ? {
          supplierShare: {
            totalValue: ownByYear.reduce((sum, y) => sum + (y.value ?? 0), 0),
            byYear: ownByYear,
            topBuyers: toRankedOrganisms(result?.ownBuyers),
          },
        }
      : {}),
    /** Registros con monto imposible: están en la lista y no están en las sumas. */
    excluded: { count: totals.excludedCount ?? 0, value: totals.excludedValue ?? 0 },
    /** Registros en que el organismo cobra: están en la lista y no están en las sumas. Valor en positivo. */
    income: { count: totals.incomeCount ?? 0, value: Math.abs(totals.incomeValue ?? 0) },
    /** Ajustes con monto: están en la lista y no están en las sumas, porque la compra ya se suma en su adjudicación. */
    amendments: { count: totals.amendmentCount ?? 0, value: totals.amendmentValue ?? 0 },
    meta: {
      unbounded: false,
      complete,
      countWithAmount: totals.countWithAmount ?? 0,
      avgValueBasis: 'contracts with a recorded amount',
      topSuppliersValueBasis: 'each supplier adds up its own awards, not the whole purchase',
    },
  }
}

/** Un filtro demasiado amplio para sumar igual tiene conteo. No es un error: antes era un 503. */
async function summarizeOrDegrade(query: Record<string, unknown>, filters: ContractFilters): Promise<ContractStats> {
  try {
    return await summarize(query, filters)
  }
  catch (error) {
    if (!isTimeLimitError(error)) throw error
    const data = await degradedStats(query, filters)
    // Faltan las sumas porque Mongo tardó, no porque el filtro no las admita: nunca reemplaza a un total.
    return { ...data, meta: { ...data.meta, complete: false } }
  }
}

/** Sólo el cálculo necesita la base: con Mongo caído, lo guardado se sigue entregando. */
function connected(compute: () => Promise<ContractStats>): () => Promise<ContractStats> {
  return async () => {
    await connectToDatabase()
    if (mongoose.connection.readyState !== 1) throw new Error('Database connection not ready')
    return compute()
  }
}

export default defineEventHandler(async (event) => {
  const startTime = Date.now()
  const query = getQuery(event)
  const filters = buildContractFilters(query)

  try {
    // La clave se arma antes de calcular: el plan de búsqueda modifica `filters`.
    const key = cacheKey(filters)
    // `tag` solo no acota: la portada (`tag=award`) deja 1,4 M de compras, y sumarlas no entra en el tope.
    const { data, at, cached } = isSelective(query) && filters.hasFilters
      ? await filteredStats(key, connected(() => summarizeOrDegrade(query, filters)))
      : await broadStats(key, connected(() => filters.hasFilters ? degradedStats(query, filters) : unboundedStats()))

    return {
      success: true,
      data: {
        ...data,
        meta: { ...data.meta, ...(cached ? { cached, cachedAt: at } : {}), executionTimeMs: Date.now() - startTime },
      },
    }
  }
  catch (error) {
    if ((error as { statusCode?: number }).statusCode) throw error

    if (isTimeLimitError(error)) {
      throw createError({
        statusCode: 503,
        statusMessage: 'Statistics timed out for this filter set - please narrow your filters',
        cause: error,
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
