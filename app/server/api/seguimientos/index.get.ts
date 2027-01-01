import { defineEventHandler, getQuery } from 'h3'
import { TrackingModel } from '../../utils/models'
import { toInt } from '../../utils/query'
import { readDatabase } from '../../utils/read-database'
import { forAi, PUBLIC_TRACKING, TRACKING_PROJECTION, trackingRow, type PublicTracking } from '../../utils/trackings'

/** Los temas políticos que el sitio sigue, primero el que tuvo el último hecho. */
export default defineEventHandler(async (event) => {
  const query = getQuery(event)
  const limit = toInt(query.limit, 20, 1, 60)
  const page = toInt(query.page, 1, 1, 500)

  const [rows, total] = await readDatabase(() => Promise.all([
    TrackingModel.find(PUBLIC_TRACKING, TRACKING_PROJECTION).sort({ lastEventAt: -1, slug: 1 }).skip((page - 1) * limit).limit(limit).maxTimeMS(5000).lean<PublicTracking[]>(),
    TrackingModel.countDocuments(PUBLIC_TRACKING).maxTimeMS(5000),
  ]))
  return { success: true, data: { items: (query.para === 'ia' ? rows.map(forAi) : rows).map(trackingRow), pagination: { page, limit, total, pages: Math.ceil(total / limit) } } }
})
