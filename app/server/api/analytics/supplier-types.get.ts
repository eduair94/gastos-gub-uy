import { createError, defineEventHandler } from 'h3'
import { publishedCategory } from '../../../../shared/utils/supplier-category'
import { connectToDatabase, mongoose } from '../../utils/database'

/**
 * Spend by TYPE of supplier — the lens the raw explorer can't give.
 *
 * Joins the per-supplier spend (supplier_patterns.totalValue) to the AI category
 * (supplier_enrichment) and sums by category: how much the state pays to media
 * vs agencies vs construction vs fuel vs co-ops vs individuals.
 *
 * ONLY the enriched suppliers are covered (the biggest by spend, so most of the
 * money — but not the 40k long tail). The response says how many suppliers and
 * how much spend it represents, so the page can be honest about coverage: this
 * is "of the categorised suppliers", not "of all state spending".
 */
const TTL_MS = 30 * 60 * 1000
let cache: { data: unknown, at: number } | null = null

export default defineEventHandler(async () => {
  if (cache && Date.now() - cache.at < TTL_MS) {
    return { success: true, data: cache.data }
  }

  await connectToDatabase()
  if (mongoose.connection.readyState !== 1) {
    throw createError({ statusCode: 503, statusMessage: 'Database connection not ready' })
  }

  const rows = await mongoose.connection.db!
    .collection('supplier_enrichment')
    .aggregate([
      // Join each enriched supplier to its spend total.
      {
        $lookup: {
          from: 'supplier_patterns',
          localField: 'name',
          foreignField: 'name',
          as: 'p',
        },
      },
      // Una razón social con dos grafías del RUT tiene dos fichas: se suman las dos.
      { $project: { _id: 0, name: 1, category: 1, spend: { $sum: '$p.totalValue' } } },
    ])
    .toArray() as Array<{ name: string, category: string, spend: number }>

  const byCategory = new Map<string, { category: string, spend: number, suppliers: number }>()
  for (const row of rows) {
    const category = publishedCategory(row.name, row.category) ?? 'otro'
    const type = byCategory.get(category) ?? { category, spend: 0, suppliers: 0 }
    type.spend += row.spend
    type.suppliers++
    byCategory.set(category, type)
  }
  const types = [...byCategory.values()].sort((a, b) => b.spend - a.spend)

  const totalSpend = types.reduce((a, t) => a + t.spend, 0)
  const totalSuppliers = types.reduce((a, t) => a + t.suppliers, 0)

  const data = {
    types: types.map(t => ({ ...t, share: totalSpend ? t.spend / totalSpend : 0 })),
    totalSpend,
    totalSuppliers,
    meta: {
      basis: 'enriched suppliers only (the biggest by spend); not the full 40k tail',
      spendField: 'supplier_patterns.totalValue',
    },
  }

  cache = { data, at: Date.now() }
  return { success: true, data }
})
