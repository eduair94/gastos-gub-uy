import { createError } from 'h3'
import type { PipelineStage } from 'mongoose'
import { ReleaseModel } from '../../../shared/models/release'
import { buildContractFilters, toMatchDocument } from '../api/contracts/index.get'
import { connectToDatabase, mongoose } from './database'
import { sourceUrl } from './query'
import { MAX_PLAUSIBLE_RELEASE_UYU } from '../../../shared/utils/plausible-amount'

/**
 * El cruce en vivo de una ficha guardada contra `releases`.
 *
 * Tres endpoints lo usan: `/api/curros/[slug]`, `/api/recopilatorios/[slug]` y
 * `/api/casos/[slug]`. Cada uno resuelve su ficha y arma su respuesta. Este
 * módulo arma el MISMO match que el explorador y devuelve totales, proveedores,
 * rubros, la serie por año y el libro de contratos.
 *
 * Los totales excluyen los artefactos de cantidad imposible (ver stats.get.ts).
 * Así un registro corrupto de la fuente no infla el total de una ficha.
 */
const MAX_TIME_MS = 9000

/** Textos fijos de `meta` que las tres respuestas comparten. */
export const CROSS_REFERENCE_META = {
  supplierValueBasis: 'upper bound; release amount is not apportioned across suppliers',
  categoryValueBasis: 'item line total (quantity x unit price) in the contract currency',
  totalExcludesAbove: MAX_PLAUSIBLE_RELEASE_UYU,
} as const

const plausible = {
  $cond: [{ $lt: ['$amount.primaryAmount', MAX_PLAUSIBLE_RELEASE_UYU] }, { $ifNull: ['$amount.primaryAmount', 0] }, 0],
}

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
      { $group: { _id: null, count: { $sum: 1 }, totalValue: { $sum: plausible } } },
    ],
    byYear: [
      { $group: { _id: '$sourceYear', count: { $sum: 1 }, value: { $sum: plausible } } },
      { $sort: { _id: 1 } },
    ],
    // El monto es por release, no por proveedor: una adjudicación con varios
    // proveedores suma su monto entero a cada uno. El orden vale; el valor es un techo.
    suppliers: [
      { $unwind: '$awards' },
      { $unwind: '$awards.suppliers' },
      { $group: { _id: '$awards.suppliers.name', value: { $sum: plausible }, count: { $sum: 1 } } },
      { $sort: { value: -1 } },
      { $limit: 10 },
    ],
    supplierCount: [
      { $unwind: '$awards' },
      { $unwind: '$awards.suppliers' },
      { $group: { _id: '$awards.suppliers.name' } },
      { $count: 'n' },
    ],
    // Gasto por rubro desde las líneas (cantidad x precio unitario) en la moneda
    // del contrato. Vale para fichas de una sola moneda; una ficha con varias
    // monedas necesitaría separar por moneda.
    categories: [
      { $unwind: '$awards' },
      { $unwind: '$awards.items' },
      {
        $group: {
          _id: '$awards.items.classification.description',
          value: { $sum: { $multiply: [{ $ifNull: ['$awards.items.quantity', 0] }, { $ifNull: ['$awards.items.unit.value.amount', 0] }] } },
          releases: { $addToSet: '$_id' },
        },
      },
      { $project: { value: 1, contracts: { $size: '$releases' } } },
      { $sort: { value: -1 } },
      { $limit: 8 },
    ],
  }
  if (withBuyers) {
    facets.buyers = [
      { $group: { _id: '$buyer.name', value: { $sum: plausible }, count: { $sum: 1 } } },
      { $sort: { value: -1 } },
      { $limit: 8 },
    ]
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
    ...(withBuyers ? { buyers: toNamed(aggResult?.buyers) } : {}),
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
