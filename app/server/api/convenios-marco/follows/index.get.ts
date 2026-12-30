import { defineEventHandler } from 'h3'
import { resolveChannels } from '../../../../../shared/alerts/channels'
import { AgreementFollowModel } from '../../../../../shared/models/agreement_follow'
import { UserModel } from '../../../../../shared/models/user'
import { requireUser } from '../../../utils/auth'
import { connectToDatabase } from '../../../utils/database'

/** Los convenios marco que sigue la persona, y si tiene prendidos los avisos por correo. */
export default defineEventHandler(async (event) => {
  const { uid } = requireUser(event)
  await connectToDatabase()
  const [compraIds, user] = await Promise.all([
    AgreementFollowModel.distinct('compraId', { userId: uid }),
    UserModel.findOne({ uid }).select('notificationPrefs').lean(),
  ])
  return { success: true, data: { compraIds, emailOn: Boolean(user && resolveChannels(user).email) } }
})
