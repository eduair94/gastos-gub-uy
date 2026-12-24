import { createError, defineEventHandler, getQuery } from 'h3'
import { connectToDatabase } from '../../utils/database'
import { BuyerPatternModel, ReleaseModel, SupplierPatternModel } from '../../utils/models'
import { organismSearchFilter, sanitizeSearch, sourceUrl, supplierSearchFilter, toInt } from '../../utils/query'
import { searchContracts } from '../../utils/search-contracts'

/** Below this length a regex scan matches most of the collection for no
 *  user benefit, so short queries return empty rather than erroring. */
const MIN_QUERY_LENGTH = 2

/** Ceiling on server time per query. This endpoint is public and unauthenticated,
 *  so a slow query must fail rather than pin a connection. */
const MAX_TIME_MS = 5000

const DEFAULT_LIMIT = 10
const MAX_LIMIT = 50

export default defineEventHandler(async (event) => {
  try {
    await connectToDatabase()

    const query = getQuery(event)
    const { type = 'all' } = query

    if (!query.q) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Search query is required',
      })
    }

    const results: Record<string, unknown> = {}

    // Anonymous input reaches a regex here, so it is escaped and length-capped
    // before it ever gets near the engine — an unescaped `(a+)+$` against 2.1M
    // documents is a ReDoS.
    const q = sanitizeSearch(query.q)

    if (!q || q.length < MIN_QUERY_LENGTH) {
      // Not an error: the frontend types into this endpoint character by
      // character, and a 400 on the first keystroke would be noise.
      if (type === 'all' || type === 'contracts') results.contracts = []
      if (type === 'all' || type === 'suppliers') results.suppliers = []
      if (type === 'all' || type === 'buyers') results.buyers = []
      return { success: true, data: results }
    }

    const limit = toInt(query.limit, DEFAULT_LIMIT, 1, MAX_LIMIT)

    const wants = (group: string) => type === 'all' || type === group

    // The three groups are independent, so they run together: the answer takes as long as the
    // slowest one, not as long as the sum.
    const [contracts, suppliers, buyers] = await Promise.all([
      wants('contracts')
        ? searchContracts(q, (filter, maxTimeMs) =>
            ReleaseModel.find(filter)
              .limit(limit)
              .select('id ocid tender.title buyer.name date')
              .maxTimeMS(maxTimeMs)
              .lean())
        : null,
      wants('suppliers')
        ? SupplierPatternModel.find(supplierSearchFilter(q)!)
            .sort({ totalValue: -1 })
            .limit(limit)
            .select('supplierId name totalContracts totalValue')
            .maxTimeMS(MAX_TIME_MS)
            .lean()
        : null,
      wants('buyers')
        ? BuyerPatternModel.find(organismSearchFilter(q)!)
            .sort({ totalSpending: -1 })
            .limit(limit)
            .select('buyerId name totalContracts totalSpending')
            .maxTimeMS(MAX_TIME_MS)
            .lean()
        : null,
    ])

    if (contracts) {
      results.contracts = contracts.hits.map(doc => ({
        ...doc,
        // ocid, not id — see utils/query.ts#sourceUrl.
        sourceUrl: sourceUrl(doc.ocid),
      }))
      results.contractsMatch = contracts.match
    }
    if (suppliers) results.suppliers = suppliers
    if (buyers) results.buyers = buyers

    return {
      success: true,
      data: results,
    }
  }
  catch (error: any) {
    // Deliberate client errors are thrown from inside this try — without
    // this guard the catch-all re-wrapped the 400 for a missing `q` as a
    // 500, telling callers we broke when in fact they did.
    if (error?.statusCode) throw error

    console.error('Error performing search:', error)
    throw createError({
      statusCode: 500,
      cause: error,
      statusMessage: 'Search failed',
    })
  }
})
