import { ProductAnalyticsModel } from './models'

export interface RelatedProduct {
  code: string
  name: string
  contractCount: number
}

/** Cuántos artículos aporta cada criterio. */
const PER_CRITERION = 4

/** Junta dos listas sin repetir código, en orden. */
export function mergeRelated(...lists: RelatedProduct[][]): RelatedProduct[] {
  const byCode = new Map<string, RelatedProduct>()
  for (const item of lists.flat()) if (!byCode.has(item.code)) byCode.set(item.code, item)
  return [...byCode.values()]
}

/**
 * Otros artículos de la misma subclase del catálogo: los más comprados y los que siguen en código.
 *
 * Los más comprados le sirven a quien lee. Los siguientes en código reparten los enlaces: un rubro
 * llega a 3.485 artículos, y con un solo criterio todas las fichas enlazarían a los mismos.
 * Medido en producción el 24-12-2026: 6 ms con el índice `rubroPath`.
 */
export async function relatedProducts(code: string, rubroPath: string | null | undefined): Promise<RelatedProduct[]> {
  if (!rubroPath) return []

  const pick = (filter: Record<string, unknown>, sort: Record<string, 1 | -1>) => ProductAnalyticsModel
    .find({ rubroPath, ...filter })
    .sort(sort)
    .limit(PER_CRITERION)
    .select('code canonicalName description contractCount')
    .maxTimeMS(2000)
    .lean()

  const [popular, next] = await Promise.all([
    pick({ code: { $ne: code } }, { contractCount: -1, code: 1 }),
    pick({ code: { $gt: code } }, { code: 1 }),
  ])

  const toRelated = (rows: typeof popular): RelatedProduct[] => rows.map(row => ({
    code: row.code,
    name: row.canonicalName || row.description || row.code,
    contractCount: row.contractCount ?? 0,
  }))
  return mergeRelated(toRelated(popular), toRelated(next))
}
