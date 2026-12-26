import { createError, defineEventHandler, getQuery } from 'h3'
import { connectToDatabase } from '../../utils/database'
import { CategoryDistributionModel } from '../../utils/models'
import { toInt, toNumberOrNull } from '../../utils/query'

export default defineEventHandler(async (event) => {
  try {
    await connectToDatabase()

    const query = getQuery(event)
    const year = toNumberOrNull(query.year)
    const limit = toInt(query.limit, 15, 1, 100)

    // Build query filter.
    //
    // category_distribution holds an all-time ranking (no `year` field) and a per-year ranking for
    // every year in the data. Both rank from 1 and both carry a `percentage` computed against their
    // own scope's total, so mixing them produces a list whose percentages do not add up against any
    // single denominator. A year-less request means the all-time rows, and only those.
    const filter: Record<string, unknown> = {
      year: year ? year : { $exists: false },
    }

    // Get category distribution from pre-calculated data
    const categories = await CategoryDistributionModel.find(filter)
      .sort({ rank: 1 })
      .limit(limit * 2) // Get more to account for duplicates
      .lean()

    if (!categories || categories.length === 0) {
      throw createError({
        // Un año sin datos es un 404. Sin año, falta el cálculo entero: es una falla y Sentry la recibe.
        statusCode: year ? 404 : 500,
        statusMessage: year ? `No data for ${year}` : 'No pre-calculated category distribution data found. Please run the pre-calculation script first.',
      })
    }

    // Remove duplicates by category name and keep the best rank
    const uniqueCategories = new Map()
    categories.forEach((category) => {
      const existingCategory = uniqueCategories.get(category.category)
      if (!existingCategory || category.rank < existingCategory.rank) {
        uniqueCategories.set(category.category, category)
      }
    })

    // Convert back to array and sort by rank, then limit
    const filteredCategories = Array.from(uniqueCategories.values())
      .sort((a, b) => a.rank - b.rank)
      .slice(0, limit)

    // Format the response to match expected interface
    const formattedCategories = filteredCategories.map((category, index) => ({
      category: category.category,
      description: category.category,
      totalAmount: category.totalAmount,
      contractCount: category.contractCount,
      percentage: category.percentage,
      rank: index + 1, // Re-rank based on filtered order
    }))

    return {
      success: true,
      data: formattedCategories,
    }
  }
  catch (error) {
    if ((error as { statusCode?: number }).statusCode === 404) throw error
    console.error('Error fetching category distribution:', error)
    throw createError({
      statusCode: 500,
      cause: error,
      statusMessage: 'Failed to fetch category distribution',
    })
  }
})
