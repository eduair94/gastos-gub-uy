import { createError } from 'h3'
import type { PipelineStage } from 'mongoose'
import { itemScale, supplierShares, UNWOUND_ITEM_UYU } from '../../../shared/utils/award-amounts'
import { ReleaseModel } from '../../../shared/models/release'
import { buildContractFilters, toMatchDocument } from '../api/contracts/index.get'
import { connectToDatabase, mongoose } from './database'
import { organismRankStages, toRankedOrganisms } from './organism-rank'
import { sourceUrl } from './query'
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
    date: Date | null
    sourceUrl: ReturnType<typeof sourceUrl>
  }>
}

export interface CrossReferenceOptions {
  /** Filas del libro de contratos, ordenadas por monto. */
  ledgerLimit: number
  /** Agrega el reparto por organismo comprador. */
  withBuyers?: boolean | undefined
}

const toNamed = (rows: NamedRow[] = []): NamedValue[] =>
  rows.filter(r => typeof r._id === 'string' && r._id).map(r => ({ name: r._id as string, value: r.value ?? 0, count: r.count }))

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
 */
export async function runCrossReference(
  queryParams: Record<string, unknown>,
  { ledgerLimit, withBuyers = false }: CrossReferenceOptions,
): Promise<CrossReference> {
  const filters = buildContractFilters(queryParams)
  const match = toMatchDocument(filters)

  // $text (cuando la consulta trae una frase) tiene que encabezar el pipeline.
  const pre: PipelineStage[] = []
  if (filters.text) pre.push({ $match: filters.text })
  if (filters.and.length) pre.push({ $match: { $and: filters.and } })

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

  const [aggResult] = await ReleaseModel.aggregate([...pre, { $facet: facets }], {
    allowDiskUse: false,
    maxTimeMS: MAX_TIME_MS,
  })

  const items = await ReleaseModel
    .find(match, {
      'id': 1,
      'ocid': 1,
      'tender.title': 1,
      'buyer.name': 1,
      'awards.suppliers.name': 1,
      'awards.items.description': 1,
      'awards.items.classification.description': 1,
      'amount.primaryAmount': 1,
      'date': 1,
    })
    .sort({ 'amount.primaryAmount': -1 })
    .limit(ledgerLimit)
    .maxTimeMS(MAX_TIME_MS)
    .lean() as LeanRelease[]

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
    ledger: items.map((doc) => {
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
