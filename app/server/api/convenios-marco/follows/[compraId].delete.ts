import { createError, defineEventHandler, getRouterParam } from 'h3'
import { AgreementFollowModel } from '../../../../../shared/models/agreement_follow'
import { requireWrite } from '../../../utils/auth'
import { connectToDatabase } from '../../../utils/database'

export default defineEventHandler(async (event) => {
  const user = requireWrite(event)
  const compraId = getRouterParam(event, 'compraId')
  if (!compraId) throw createError({ statusCode: 400, statusMessage: 'Falta compraId' })
  await connectToDatabase()
  await AgreementFollowModel.deleteOne({ userId: user.uid, compraId })
  return { success: true }
})
