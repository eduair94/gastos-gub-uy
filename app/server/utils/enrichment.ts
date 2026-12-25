import { publishedCategory, storedCategoriesFor } from '../../../shared/utils/supplier-category'
import { mongoose } from './database'

/**
 * Shared read side of supplier_enrichment (written by src/jobs/enrich-suppliers.ts).
 *
 * La categoría pasa por `publishedCategory`, que descarta lo que el nombre no sostiene. La
 * descripción del modelo no se publica: la escribió sin otra fuente que el nombre, y puso a una
 * constructora de escuelas como empresa de «servicios funerarios».
 */

export interface Enrichment {
  category: string | null
}

const EMPTY: Enrichment = { category: null }

/** Gated enrichment for a set of supplier names, keyed by exact name. */
export async function fetchEnrichment(names: string[]): Promise<Map<string, Enrichment>> {
  const out = new Map<string, Enrichment>()
  const uniq = [...new Set(names.filter(Boolean))]
  if (!uniq.length || mongoose.connection.readyState !== 1) return out

  const rows = await mongoose.connection.db!
    .collection('supplier_enrichment')
    .find({ name: { $in: uniq } }, { projection: { name: 1, category: 1, confidence: 1 } })
    .toArray()

  for (const e of rows as Array<{ name: string, category?: string, confidence?: number }>) {
    out.set(e.name, { category: (e.confidence ?? 0) >= 0.5 ? publishedCategory(e.name, e.category) : null })
  }
  return out
}

/** Attach {category} to each item by its supplier name. */
export async function attachEnrichment<T>(items: T[], getName: (item: T) => string): Promise<Array<T & Enrichment>> {
  const map = await fetchEnrichment(items.map(getName))
  return items.map(it => ({ ...it, ...(map.get(getName(it)) ?? EMPTY) }))
}

/**
 * The `sup.cat.*` values a supplier can be filtered by (mirrors SupplierChip;
 * excludes 'otro', which never renders as a chip). The single source of truth for
 * both the /api/suppliers and /api/contacts "type" filters.
 */
export const CATEGORIES = new Set([
  'medio-tv', 'medio-radio', 'medio-prensa', 'medio-digital', 'medio-via-publica',
  'agencia-publicidad', 'productora', 'organismo-publico', 'empresa', 'cooperativa', 'persona',
])

/**
 * Supplier names whose enrichment resolves to `category`, gated the same way
 * `fetchEnrichment` gates what it shows (confidence >= 0.5) so a "type" filter
 * never matches a supplier whose chip wouldn't actually render that category.
 */
export async function fetchNamesByCategory(category: string): Promise<string[]> {
  if (!category || mongoose.connection.readyState !== 1) return []
  const rows = await mongoose.connection.db!
    .collection('supplier_enrichment')
    .find({ category: { $in: storedCategoriesFor(category) }, confidence: { $gte: 0.5 } }, { projection: { name: 1, category: 1, _id: 0 } })
    .toArray()
  return (rows as unknown as Array<{ name: string, category: string }>)
    .filter(r => publishedCategory(r.name, r.category) === category)
    .map(r => r.name)
}
