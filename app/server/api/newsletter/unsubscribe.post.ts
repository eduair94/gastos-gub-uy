import { createError, defineEventHandler } from 'h3'
import { unsubscribeTokenFrom } from '../../utils/body-text'
import { connectToDatabase } from '../../utils/database'
import { UserModel } from '../../../../shared/models/user'

export default defineEventHandler(async (event) => {
  const token = await unsubscribeTokenFrom(event)
  if (!token) throw createError({ statusCode: 400, statusMessage: 'Falta token' })

  await connectToDatabase()
  const result = await UserModel.updateOne(
    { unsubscribeToken: token },
    {
      $set: {
        'newsletter.subscribed': false,
        'newsletter.unsubscribedAt': new Date(),
        'newsletter.source': 'account',
      },
    },
  )
  return { success: true, data: { unsubscribed: result.matchedCount > 0 } }
})
