import { createError, defineEventHandler, getRouterParam } from 'h3'
import type { IBuyerPattern } from '../../../../shared/types/database'
import { connectToDatabase } from '../../utils/database'
import { BuyerPatternModel, ReleaseModel } from '../../utils/models'
import { isTimeLimitError } from '../../utils/search-contracts'

/** El día en que se registró la compra, «2026-12-23», o null si no se conoce. */
function isoDay(date?: Date | string | null): string | null {
  return date ? new Date(date).toISOString().slice(0, 10) : null
}

/**
 * El día de la primera adjudicación con monto, la misma base que `years` y `lastAwardAt`.
 *
 * El piso deja que el índice buyer.id + date conteste sin recorrer los llamados anteriores. Es el año
 * previo al primero porque `years` sale del año del archivo de origen, y la fecha puede ser anterior.
 * Si la consulta no llega a tiempo la fecha queda en null: el resto de la ficha no depende de ella.
 */
async function firstAwardDay(buyerId: string, years: number[]): Promise<string | null> {
  if (!years.length) return null
  const since = new Date(Date.UTC(Math.min(...years) - 1, 0, 1))
  try {
    const first = await ReleaseModel.findOne(
      { 'buyer.id': buyerId, 'tag': 'award', 'amount.primaryAmount': { $gt: 0 }, 'date': { $gte: since } },
      { date: 1 },
    ).sort({ date: 1 }).maxTimeMS(5000).lean()
    return isoDay(first?.date)
  }
  catch (error) {
    if (isTimeLimitError(error)) return null
    throw error
  }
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

    return {
      buyerId: buyerPattern.buyerId,
      name: buyerPattern.name,
      totalContracts: buyerPattern.totalContracts,
      totalSpending: buyerPattern.totalSpending,
      avgContractValue: buyerPattern.avgContractValue,
      yearCount: buyerPattern.yearCount,
      years: buyerPattern.years,
      supplierCount: buyerPattern.supplierCount,
      firstContractDate: await firstAwardDay(buyerPattern.buyerId, buyerPattern.years),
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
