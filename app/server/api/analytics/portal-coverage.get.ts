import { defineEventHandler } from 'h3'
import { PORTAL_FIRST_DAY, portalCoveredFrom } from '../../../../shared/integrated-buyers'
import { connectToDatabase } from '../../utils/database'
import { PortalDayModel } from '../../utils/models'

/**
 * Hasta dónde llegó la incorporación de las compras que el feed mensual omite.
 *
 * `complete` apaga el aviso de `PortalGapNotice.vue`. Lee un documento chico por día sincronizado.
 */
export default defineEventHandler(async () => {
  await connectToDatabase()
  const days = await PortalDayModel.find({ open: { $ne: true } }, { _id: 1 }).lean()
  const coveredFrom = portalCoveredFrom(days.map(d => d._id))
  return {
    success: true,
    data: { coveredFrom, complete: coveredFrom !== null && coveredFrom <= PORTAL_FIRST_DAY },
  }
})
