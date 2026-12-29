import { createHash } from 'node:crypto'
import { createError } from 'h3'
import type { PipelineStage } from 'mongoose'
import { itemScale, keepAwardsOf, keepMatchingLines, supplierShares, UNWOUND_ITEM_UYU, WITHOUT_AMENDMENTS } from '../../../shared/utils/award-amounts'
import { ReleaseModel } from '../../../shared/models/release'
import { buildContractFilters, chosenSuppliers, splitNames } from '../api/contracts/index.get'
import { connectToDatabase, mongoose } from './database'
import { organismRankStages, toRankedOrganisms } from './organism-rank'
import { planClauses } from './plan-clauses'
import { sourceUrl } from './query'
import { isTimeLimitError } from './search-contracts'
import { createSharedCache } from './shared-cache'
import { SPENT_AMOUNT } from './spent-amount'
import { MAX_PLAUSIBLE_RELEASE_UYU } from '../../../shared/utils/plausible-amount'

/**
 * El cruce en vivo de una ficha guardada contra `releases`.
 *
 * Tres endpoints lo usan: `/api/curros/[slug]`, `/api/recopilatorios/[slug]` y
 * `/api/casos/[slug]`. Cada uno resuelve su ficha y arma su respuesta. Este
 * módulo arma el MISMO match que el explorador y devuelve totales, proveedores,
 * rubros, la serie por año y el libro de contratos.
 *
 * Los totales excluyen los montos imposibles y lo que el organismo cobra (ver spent-amount.ts).
 * Así un registro corrupto de la fuente no infla el total de una ficha.
 */
const MAX_TIME_MS = 9000

/** Textos fijos de `meta` que las tres respuestas comparten. */
export const CROSS_REFERENCE_META = {
  supplierValueBasis: 'the amount of each purchase, split among its suppliers by what each one won',
  categoryValueBasis: 'the amount of each purchase in Uruguayan pesos, split among its items by line total',
  totalExcludesAbove: MAX_PLAUSIBLE_RELEASE_UYU,
} as const

interface LeanRelease {
  id?: string
  ocid?: string
  tender?: { title?: string }
  buyer?: { name?: string }
  awards?: Array<{ suppliers?: Array<{ name?: string }>, items?: Array<{ description?: string, classification?: { description?: string } }> }>
  amount?: { primaryAmount?: number }
  date?: Date
}

interface NamedRow { _id: unknown, value: number, count: number }

export interface NamedValue { name: string, value: number, count: number }

export interface CrossReference {
  kpis: { total: number, count: number, suppliers: number }
  byYear: Array<{ year: number, count: number, value: number }>
  suppliers: NamedValue[]
  /** Sólo cuando se pide con `withBuyers`. */
  buyers?: NamedValue[] | undefined
  categories: Array<{ name: string, value: number, contracts: number }>
  ledger: Array<{
    id: string | undefined
    title: string | null
    buyerName: string | null
    supplier: string | null
    amount: number | null
    /** Texto ISO cuando el cruce sale del almacén compartido. */
    date: Date | string | null
    sourceUrl: ReturnType<typeof sourceUrl>
  }>
}

export interface CrossReferenceOptions {
  /** Filas del libro de contratos, ordenadas por monto. */
  ledgerLimit: number
  /** Agrega el reparto por organismo comprador. */
  withBuyers?: boolean | undefined
  /** Cuenta sólo los renglones que nombran el asunto, y no la compra entera (ver `keepMatchingLines`). */
  lines?: {
    /** Palabras para el índice de texto. Alcanza con que aparezca una. */
    words: string
    /** Expresión que el texto del renglón tiene que cumplir. */
    pattern: string
  } | undefined
}

const toNamed = (rows: NamedRow[] = []): NamedValue[] =>
  rows.filter(r => typeof r._id === 'string' && r._id).map(r => ({ name: r._id as string, value: r.value ?? 0, count: r.count }))

/**
 * El libro de contratos, los de mayor monto primero.
 *
 * Sale de la misma lectura que los totales. Antes era una segunda consulta, y con una frase
 * en el filtro Mongo volvía a traer todos los documentos: la ficha tardaba el doble.
 *
 * Un ajuste no entra: la compra ya está en la lista por su adjudicación, y el total tampoco lo suma.
 */
export function ledgerStages(limit: number): PipelineStage.FacetPipelineStage[] {
  return [
    { $match: WITHOUT_AMENDMENTS },
    { $sort: { 'amount.primaryAmount': -1 } },
    { $limit: limit },
    {
      $project: {
        'id': 1,
        'ocid': 1,
        'tender.title': 1,
        'buyer.name': 1,
        'awards.suppliers.name': 1,
        'awards.items.description': 1,
        'awards.items.classification.description': 1,
        'amount.primaryAmount': 1,
        'date': 1,
      },
    },
  ]
}

/**
 * El cruce guardado una hora. Una frase común tardaba 8 s por visita y a veces cortaba con 500.
 *
 * Guarda sólo las cifras. El texto de la ficha y sus fuentes salen del código en cada pedido: una
 * corrección se ve apenas termina el deploy. Un cruce que falla lanza el error y no se guarda.
 *
 * Un cruce de más de una hora se entrega igual y se recalcula por detrás. Pasado un día se calcula de nuevo.
 * Si Mongo corta ese cálculo por tiempo, la ficha muestra el último, de hasta una semana.
 * Si cambian las etapas o `SPENT_AMOUNT`, subí la versión del prefijo.
 */
const cachedCross = createSharedCache<CrossReference>({
  prefix: 'cross-reference:v5',
  freshMs: 60 * 60 * 1000,
  keepMs: 24 * 60 * 60 * 1000,
  rescue: {
    maxAgeMs: 7 * 24 * 60 * 60 * 1000,
    when: isTimeLimitError,
    report: error => useNitroApp().captureError(error as Error, { tags: ['cross-reference', 'rescued'] }),
  },
  store: () => useStorage('apiCache'),
})

/** Una clave por filtro y por forma del resultado. Es un hash: algunos filtros nombran cientos de organismos. */
export function crossReferenceKey(
  queryParams: Record<string, unknown>,
  { ledgerLimit, withBuyers = false, lines }: CrossReferenceOptions,
): string {
  const params = Object.entries(queryParams)
    .filter(([, value]) => value != null)
    .sort(([a], [b]) => (a < b ? -1 : 1))
  return createHash('sha256').update(JSON.stringify([params, ledgerLimit, withBuyers, ...(lines ? [lines.words, lines.pattern] : [])])).digest('hex')
}

/** Abre la conexión o corta con 503. */
export async function requireDatabase(): Promise<void> {
  await connectToDatabase()
  if (mongoose.connection.readyState !== 1) {
    throw createError({ statusCode: 503, statusMessage: 'Database connection not ready' })
  }
}

/**
 * Corre el cruce para `queryParams`, que son los mismos parámetros que lee el
 * explorador (`/api/contracts`). Llamá antes a `requireDatabase()`.
 *
 * Un corte por tiempo sale como 503: la ficha existe y el rastreador tiene que volver.
 */
export async function runCrossReference(
  queryParams: Record<string, unknown>,
  options: CrossReferenceOptions,
): Promise<CrossReference> {
  try {
    const { data } = await cachedCross(crossReferenceKey(queryParams, options), () => computeCrossReference(queryParams, options))
    return data
  }
  catch (error) {
    if (!isTimeLimitError(error)) throw error
    throw createError({ statusCode: 503, statusMessage: 'Cross-reference timed out', cause: error })
  }
}

async function computeCrossReference(
  queryParams: Record<string, unknown>,
  { ledgerLimit, withBuyers = false, lines }: CrossReferenceOptions,
): Promise<CrossReference> {
  const filters = buildContractFilters(queryParams)

  // $text (cuando la consulta trae una frase) tiene que encabezar el pipeline.
  const pre: PipelineStage[] = []
  if (lines) pre.push({ $match: { $text: { $search: lines.words } } })
  else if (filters.text) pre.push({ $match: filters.text })
  if (filters.and.length) pre.push({ $match: { $and: planClauses(filters.and) } })
  if (lines) pre.push(...keepMatchingLines(lines.pattern))
  // Una ficha que nombra empresas suma lo que ganaron ellas, no la compra que compartieron.
  const { ids, names } = chosenSuppliers(queryParams)
  if (ids.length || names.length) pre.push(...keepAwardsOf({ ids, ...splitNames(names) }))

  const facets: Record<string, PipelineStage.FacetPipelineStage[]> = {
    totals: [
      { $group: { _id: null, count: { $sum: 1 }, totalValue: { $sum: SPENT_AMOUNT } } },
    ],
    byYear: [
      { $group: { _id: '$sourceYear', count: { $sum: 1 }, value: { $sum: SPENT_AMOUNT } } },
      { $sort: { _id: 1 } },
    ],
    // Cada proveedor suma lo que ganó, no la compra entera.
    suppliers: [
      { $project: { share: supplierShares(SPENT_AMOUNT) } },
      { $unwind: '$share' },
      { $group: { _id: '$share.name', value: { $sum: '$share.value' }, count: { $sum: 1 } } },
      { $sort: { value: -1 } },
      { $limit: 10 },
    ],
    supplierCount: [
      { $unwind: '$awards' },
      { $unwind: '$awards.suppliers' },
      { $group: { _id: '$awards.suppliers.name' } },
      { $count: 'n' },
    ],
    // Cada rubro suma su parte del total en pesos. Sumar cantidad por precio mezclaba dólares con
    // pesos y volvía a traer los totales que el corrector ya había arreglado.
    categories: [
      { $addFields: { _fx: itemScale(SPENT_AMOUNT) } },
      { $unwind: '$awards' },
      { $unwind: '$awards.items' },
      {
        $group: {
          _id: '$awards.items.classification.description',
          value: { $sum: UNWOUND_ITEM_UYU },
          releases: { $addToSet: '$_id' },
        },
      },
      { $project: { value: 1, contracts: { $size: '$releases' } } },
      { $sort: { value: -1 } },
      { $limit: 8 },
    ],
  }
  if (withBuyers) {
    facets.buyers = organismRankStages(SPENT_AMOUNT, 8)
  }
  facets.ledger = ledgerStages(ledgerLimit)

  const [aggResult] = await ReleaseModel.aggregate([...pre, { $facet: facets }], {
    allowDiskUse: false,
    maxTimeMS: MAX_TIME_MS,
  })

  const totals = aggResult?.totals?.[0] ?? { count: 0, totalValue: 0 }

  return {
    kpis: {
      total: totals.totalValue ?? 0,
      count: totals.count ?? 0,
      suppliers: aggResult?.supplierCount?.[0]?.n ?? 0,
    },
    byYear: (aggResult?.byYear ?? [])
      .filter((b: { _id: unknown }) => Number.isFinite(Number(b._id)))
      .map((b: { _id: unknown, count: number, value: number }) => ({ year: Number(b._id), count: b.count, value: b.value ?? 0 })),
    suppliers: toNamed(aggResult?.suppliers),
    ...(withBuyers ? { buyers: toRankedOrganisms(aggResult?.buyers) } : {}),
    categories: (aggResult?.categories ?? [])
      .filter((c: { _id: unknown }) => typeof c._id === 'string' && c._id)
      .map((c: { _id: string, value: number, contracts: number }) => ({ name: c._id, value: c.value ?? 0, contracts: c.contracts })),
    ledger: ((aggResult?.ledger ?? []) as LeanRelease[]).map((doc) => {
      const firstAward = doc.awards?.[0]
      const firstItem = firstAward?.items?.[0]
      return {
        id: doc.id,
        title: doc.tender?.title || firstItem?.description || firstItem?.classification?.description || null,
        buyerName: doc.buyer?.name ?? null,
        supplier: firstAward?.suppliers?.[0]?.name ?? null,
        amount: doc.amount?.primaryAmount ?? null,
        date: doc.date ?? null,
        sourceUrl: sourceUrl(doc.ocid),
      }
    }),
  }
}
