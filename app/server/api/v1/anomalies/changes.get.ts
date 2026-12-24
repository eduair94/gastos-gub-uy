import { defineEventHandler, getQuery } from 'h3'
import { connectToDatabase } from '../../../utils/database'
import { AnomalyModel } from '../../../../../shared/models/anomaly'
import { readChanges } from '../../../utils/changes-feed'
import { toNumberOrNull } from '../../../utils/query'
import { parseCategories } from '../../../../../shared/utils/anomaly-categories'

/** Las anomalías detectadas por primera vez después de `since`. Ver utils/changes-feed.ts. */
const PROJECTION = 'type severity severityRank releaseId awardId detectedValue currency confidence description metadata.supplierName metadata.buyerName metadata.zScore metadata.itemDescription aiVerdict.explainable aiVerdict.category firstDetectedAt'

export default defineEventHandler(async (event) => {
  const q = getQuery(event)

  const filter: Record<string, unknown> = {}
  const minZ = toNumberOrNull(q.minZ)
  if (minZ !== null) filter['metadata.zScore'] = { $gte: minZ }
  const minAmount = toNumberOrNull(q.minAmount)
  if (minAmount !== null) filter.detectedValue = { $gte: minAmount }
  if (typeof q.severity === 'string' && q.severity) filter.severity = q.severity
  if (typeof q.currency === 'string' && q.currency) filter.currency = q.currency.toUpperCase()
  const categories = parseCategories(q.category)
  if (categories.length === 1) filter['aiVerdict.category'] = categories[0]
  else if (categories.length > 1) filter['aiVerdict.category'] = { $in: categories }

  await connectToDatabase()
  return readChanges(AnomalyModel, { query: q, clock: 'firstDetectedAt', filter, projection: PROJECTION })
})
