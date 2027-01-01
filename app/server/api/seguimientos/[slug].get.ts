import { createError, defineEventHandler, getQuery, getRouterParam } from 'h3'
import { TrackingModel } from '../../utils/models'
import { readDatabase } from '../../utils/read-database'
import { forAi, outletCount, PUBLIC_TRACKING, TRACKING_PROJECTION, type PublicTracking } from '../../utils/trackings'

/** Un tema con su cronología entera. Una falla de la base es un 503: un 404 sacaría la página de Google. */
export default defineEventHandler(async (event) => {
  const slug = getRouterParam(event, 'slug') ?? ''
  if (!/^[a-z0-9-]{3,120}$/.test(slug)) throw createError({ statusCode: 404, statusMessage: 'Seguimiento no encontrado' })

  const found = await readDatabase(() => TrackingModel.findOne({ slug, ...PUBLIC_TRACKING }, TRACKING_PROJECTION).maxTimeMS(5000).lean<PublicTracking | null>())
  if (!found) throw createError({ statusCode: 404, statusMessage: 'Seguimiento no encontrado' })
  const tracking = getQuery(event).para === 'ia' ? forAi(found) : found
  return { success: true, data: { ...tracking, outletCount: outletCount(tracking.events) } }
})
