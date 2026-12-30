import { defineEventHandler, getQuery } from 'h3'
import { connectToDatabase } from '../../../utils/database'
import { OpenCallModel } from '../../../../../shared/models/open_call'
import { readChanges } from '../../../utils/changes-feed'
import { callSourceUrl } from '../../../../../shared/utils/ocid'
import { toArray } from '../../../utils/query'

/** Los llamados que el sitio registró después de `since`. Ver utils/changes-feed.ts. */
const PROJECTION = 'compraId ocid source sourceUrl title buyer procuringEntity procurementMethodDetails status publishDate tenderPeriod classificationSet estimatedValue currency firstSeenAt'

export default defineEventHandler(async (event) => {
  const q = getQuery(event)

  const filter: Record<string, unknown> = {}
  const statuses = toArray(q.status)
  if (statuses.length) filter.status = { $in: statuses }
  const categories = toArray(q.category)
  if (categories.length) filter.classificationSet = { $in: categories }
  const buyers = toArray(q.buyer)
  if (buyers.length) filter['buyer.id'] = { $in: buyers }

  await connectToDatabase()
  const page = await readChanges<{ _id: unknown, ocid?: string, sourceUrl?: string }>(OpenCallModel, {
    query: q, clock: 'firstSeenAt', filter, projection: PROJECTION,
  })
  return { ...page, data: page.data.map(r => ({ ...r, sourceUrl: callSourceUrl(r) })) }
})
