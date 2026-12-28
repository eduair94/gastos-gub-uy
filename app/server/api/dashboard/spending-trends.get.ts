import { createError, defineEventHandler, getQuery } from 'h3'
import { SpendingTrendsModel } from '../../../../shared/models'
import { connectToDatabase } from '../../utils/database'
import { numberParam } from '../../utils/query'

export default defineEventHandler(async (event) => {
  try {
    // Connect to database
    await connectToDatabase()

    const query = getQuery(event)
    const { years, groupBy = 'year' } = query

    // Build query filter
    const filter: Record<string, any> = {
      groupBy: groupBy,
    }

    // Filter by years if specified. El parámetro se puede repetir, así que cada valor se lee solo.
    const yearArray = [years].flat().map(value => numberParam({ years: value }, 'years')).filter(year => year !== null)
    if (yearArray.length) filter.year = { $in: yearArray }

    // Get the latest pre-calculated spending trends
    const spendingTrends = await SpendingTrendsModel.find(filter)
      .sort({ date: 1 })
      .lean()

    if (!spendingTrends || spendingTrends.length === 0) {
      throw createError({
        statusCode: 404,
        statusMessage: 'No pre-calculated spending trends found. Please run the pre-calculation script first.',
      })
    }

    // Transform data to match the expected format
    const data = spendingTrends.map(trend => ({
      date: trend.date,
      value: trend.value,
      count: trend.count,
    }))

    return {
      success: true,
      data,
    }
  }
  catch (error) {
    // El 404 de arriba no es una falla: antes salía como 500 y Sentry lo contaba como una.
    if ((error as { statusCode?: number }).statusCode) throw error
    console.error('Error fetching spending trends:', error)
    throw createError({
      statusCode: 500,
      cause: error,
      statusMessage: 'Failed to fetch spending trends',
    })
  }
})
