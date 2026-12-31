import { createError, defineEventHandler, getRouterParam } from 'h3'
import { connectToDatabase, mongoose } from '../../utils/database'
import { TrackingModel } from '../../utils/models'
import { outletCount, PUBLIC_TRACKING, TRACKING_PROJECTION, type PublicTracking } from '../../utils/trackings'

/** Un tema con su cronología entera. Una falla de la base es un 503: un 404 sacaría la página de Google. */
export default defineEventHandler(async (event) => {
  const slug = getRouterParam(event, 'slug') ?? ''
  if (!/^[a-z0-9-]{3,120}$/.test(slug)) throw createError({ statusCode: 404, statusMessage: 'Seguimiento no encontrado' })

  await connectToDatabase()
  if (mongoose.connection.readyState !== 1) throw createError({ statusCode: 503, statusMessage: 'Database connection not ready' })

  const tracking = await TrackingModel.findOne({ slug, ...PUBLIC_TRACKING }, TRACKING_PROJECTION).maxTimeMS(5000).lean<PublicTracking | null>()
  if (!tracking) throw createError({ statusCode: 404, statusMessage: 'Seguimiento no encontrado' })
  return { success: true, data: { ...tracking, outletCount: outletCount(tracking.events) } }
})
