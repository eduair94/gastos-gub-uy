import { createError, defineEventHandler, getQuery } from 'h3'
import { connectToDatabase, mongoose } from '../../utils/database'
import { TrackingModel } from '../../utils/models'
import { toInt } from '../../utils/query'
import { PUBLIC_TRACKING, TRACKING_PROJECTION, trackingRow, type PublicTracking } from '../../utils/trackings'

/** Los temas políticos que el sitio sigue, primero el que tuvo el último hecho. */
export default defineEventHandler(async (event) => {
  const query = getQuery(event)
  const limit = toInt(query.limit, 20, 1, 60)
  const page = toInt(query.page, 1, 1, 500)

  await connectToDatabase()
  if (mongoose.connection.readyState !== 1) throw createError({ statusCode: 503, statusMessage: 'Database connection not ready' })

  const [rows, total] = await Promise.all([
    TrackingModel.find(PUBLIC_TRACKING, TRACKING_PROJECTION).sort({ lastEventAt: -1, slug: 1 }).skip((page - 1) * limit).limit(limit).maxTimeMS(5000).lean<PublicTracking[]>(),
    TrackingModel.countDocuments(PUBLIC_TRACKING).maxTimeMS(5000),
  ])
  return { success: true, data: { items: rows.map(trackingRow), pagination: { page, limit, total, pages: Math.ceil(total / limit) } } }
})
