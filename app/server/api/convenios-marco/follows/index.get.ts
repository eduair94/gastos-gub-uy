import { defineEventHandler } from 'h3'
import { AgreementFollowModel } from '../../../../../shared/models/agreement_follow'
import { requireUser } from '../../../utils/auth'
import { connectToDatabase } from '../../../utils/database'

/** Los convenios marco que sigue la persona. */
export default defineEventHandler(async (event) => {
  const user = requireUser(event)
  await connectToDatabase()
  return { success: true, data: await AgreementFollowModel.distinct('compraId', { userId: user.uid }) }
})
