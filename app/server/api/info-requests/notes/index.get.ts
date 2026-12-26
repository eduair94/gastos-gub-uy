import { defineEventHandler, setResponseHeader } from 'h3'
import { type IInfoRequest, InfoRequestModel } from '../../../../../shared/models/info_request'
import { connectToDatabase } from '../../../utils/database'
import { publicNote } from '../../../utils/info-request-public'

/**
 * Las notas de pedidos vencidos sin respuesta, la más nueva primero.
 *
 * La lee la ronda de LinkedIn del dueño para escribirles a periodistas. Sólo sirven las que tienen
 * `press: true`. `no-store`: una nota retirada no puede seguir en una caché.
 */
export default defineEventHandler(async (event) => {
  setResponseHeader(event, 'Cache-Control', 'no-store')
  await connectToDatabase()
  const rows = await InfoRequestModel.find({ noteAt: { $ne: null } }).sort({ noteAt: -1 }).limit(100).maxTimeMS(5000).lean<IInfoRequest[]>()
  return { success: true, data: rows.flatMap(row => publicNote(row) ?? []) }
})
