import { createError, defineEventHandler, getRouterParam } from 'h3'
import type { IBuyerPattern } from '../../../../shared/types/database'
import { connectToDatabase } from '../../utils/database'
import { BuyerPatternModel, ReleaseModel } from '../../utils/models'

/** El día en que se registró la compra, «2026-12-23», o null si no se conoce. */
function isoDay(date?: Date | string | null): string | null {
  return date ? new Date(date).toISOString().slice(0, 10) : null
}

export default defineEventHandler(async (event) => {
  try {
    // Connections are opened on demand per route (the database plugin is
    // disabled). Without this the first request after a cold start —
    // typically someone opening a shared agency link — dies with
    // "Cannot call buyer_patterns.findOne() before initial connection is
    // complete". Every sibling route already does this.
    await connectToDatabase()

    const buyerId = getRouterParam(event, 'id')

    if (!buyerId) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Buyer ID is required',
      })
    }

    // Get buyer information from BuyerPatternModel (primary source)
    const buyerPattern = await BuyerPatternModel.findOne({ buyerId }).lean() as IBuyerPattern | null

    if (!buyerPattern) {
      throw createError({
        statusCode: 404,
        statusMessage: 'Buyer not found',
      })
    }

    // La fecha de la primera compra sale del registro. Hasta el 25-12-2026 la respuesta la inventaba
    // con el año («2012-01-01»), y la última quedaba en el futuro («2026-12-31»).
    // El piso por año deja que el índice buyer.id + date conteste sin recorrer los llamados anteriores.
    const firstYear = buyerPattern.years.length ? Math.min(...buyerPattern.years) : null
    const first = firstYear === null
      ? null
      : await ReleaseModel.findOne(
          { 'buyer.id': buyerPattern.buyerId, 'tag': 'award', 'date': { $gte: new Date(Date.UTC(firstYear, 0, 1)) } },
          { date: 1 },
        ).sort({ date: 1 }).maxTimeMS(5000).lean()

    return {
      buyerId: buyerPattern.buyerId,
      name: buyerPattern.name,
      totalContracts: buyerPattern.totalContracts,
      totalSpending: buyerPattern.totalSpending,
      avgContractValue: buyerPattern.avgContractValue,
      yearCount: buyerPattern.yearCount,
      years: buyerPattern.years,
      supplierCount: buyerPattern.supplierCount,
      firstContractDate: isoDay(first?.date),
      lastContractDate: isoDay(buyerPattern.lastAwardAt),
      lastUpdated: buyerPattern.lastUpdated,
    }
  }
  catch (error: any) {
    if (error.statusCode) {
      throw error
    }

    console.error('Error fetching buyer details:', error)
    throw createError({
      statusCode: 500,
      cause: error,
      statusMessage: 'Internal server error',
    })
  }
})
