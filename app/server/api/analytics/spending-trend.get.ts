import { createError, defineEventHandler } from 'h3'
import { connectToDatabase } from '../../utils/database'
import { SpendingTrendModel } from '../../utils/models'
import { spendingYearView } from '../../utils/spending-year'
import { MACRO_SOURCE } from '../../../../shared/macro-uruguay'
import type { ISpendingTrendYear } from '../../../../shared/models/spending_trend'

/**
 * Year-over-year spending analysis — the data behind /analytics/evolucion-gasto.
 *
 * Serves the precomputed `spending_trend` collection (one document per year,
 * rebuilt weekly by src/jobs/refresh-spending-trend.ts). 25 documents, so the
 * whole series ships at once and the page switches lens, year and view
 * client-side without refetching. Nothing is aggregated on the request path.
 *
 * The `method` block travels with the data on purpose: the artefact ceiling and
 * the deflator are the two decisions that make this series differ from a naive
 * SUM, and the page has to be able to state them.
 */
export default defineEventHandler(async () => {
  try {
    await connectToDatabase()

    const years = await SpendingTrendModel.find({}).sort({ year: 1 }).lean()
    if (!years.length) {
      throw createError({
        statusCode: 503,
        statusMessage: 'Spending trend not computed yet. Run the refresh-spending-trend job.',
      })
    }

    const rows = years.map(y => spendingYearView(y as unknown as ISpendingTrendYear))

    const totalExcluded = rows.reduce((s, r) => s + r.excludedCount, 0)

    return {
      success: true,
      data: {
        years: rows,
        calculatedAt: (years[0] as any)?.calculatedAt ?? null,
        method: {
          /** Real (today's-pesos) value above which a single release is treated as an artefact. */
          artifactCeilingReal: 5e10,
          totalExcluded,
          deflator: 'BCU Unidad Indexada, monthly',
          fx: 'BCU monthly average, at each contract\'s own month',
          macroSource: MACRO_SOURCE,
        },
      },
    }
  }
  catch (error: any) {
    if (error?.statusCode) throw error
    console.error('Error reading spending trend:', error)
    throw createError({ statusCode: 500, cause: error, statusMessage: 'Failed to read spending trend' })
  }
})
