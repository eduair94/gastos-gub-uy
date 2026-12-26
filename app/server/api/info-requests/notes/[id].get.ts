import { createError, defineEventHandler, getRouterParam, setResponseHeader } from 'h3'
import { type IInfoRequest, InfoRequestModel } from '../../../../../shared/models/info_request'
import { connectToDatabase } from '../../../utils/database'
import { exampleNote, publicNote } from '../../../utils/info-request-public'

/** Una nota. La que no existe y la que el dueño retiró contestan 404. */
export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id') ?? ''
  if (id === 'ejemplo') return { success: true, data: exampleNote() }
  if (!/^[a-f0-9]{24}$/.test(id)) throw createError({ statusCode: 404, statusMessage: 'Nota no encontrada' })
  setResponseHeader(event, 'Cache-Control', 'no-store')
  await connectToDatabase()
  const data = publicNote(await InfoRequestModel.findById(id).maxTimeMS(5000).lean<IInfoRequest>())
  if (!data) throw createError({ statusCode: 404, statusMessage: 'Nota no encontrada' })
  return { success: true, data }
})
