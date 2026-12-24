import { createError, defineEventHandler, getQuery } from 'h3'
import { connectToDatabase } from '../../utils/database'
import { BuyerPatternModel } from '../../utils/models'
import { organismSearchFilter, toInt } from '../../utils/query'

export default defineEventHandler(async (event) => {
  try {
    await connectToDatabase()

    const query = getQuery(event)
    const {
      search,
      sortBy = 'totalSpending',
      sortOrder = 'desc',
    } = query
    const page = toInt(query.page, 1, 1, 1_000_000)
    const limit = toInt(query.limit, 20, 1, 1000)

    // Build query filter
    const filter: Record<string, unknown> = { ...organismSearchFilter(search) }

    // Build sort options
    const sortField = sortBy === 'totalSpending'
      ? 'totalSpending'
      : sortBy === 'totalContracts'
        ? 'totalContracts'
        : sortBy === 'name'
          ? 'name'
          : 'totalSpending'
    // Was `? 1 : 1` — a typo that made every sort ascending, so
    // "top buyers by spending" silently returned the smallest.
    const sortDirection = sortOrder === 'asc' ? 1 : -1
    const sortOptions: Record<string, 1 | -1> = { [sortField]: sortDirection as 1 | -1 }

    // Calculate pagination
    const skip = (page - 1) * limit

    // Execute query
    const [buyers, total] = await Promise.all([
      BuyerPatternModel.find(filter)
        .sort(sortOptions)
        .skip(skip)
        .limit(limit)
        .lean(),
      BuyerPatternModel.countDocuments(filter),
    ])

    return {
      success: true,
      data: {
        buyers,
        pagination: {
          page: page,
          limit: limit,
          total,
          totalPages: Math.ceil(total / limit),
        },
      },
    }
  }
  catch (error) {
    console.error('Error fetching buyers:', error)
    throw createError({
      statusCode: 500,
      cause: error,
      statusMessage: 'Failed to fetch buyers',
    })
  }
})
