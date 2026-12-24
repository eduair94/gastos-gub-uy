import { createError, defineEventHandler, getRequestHeader, readBody } from 'h3'
import { connectToDatabase } from '../../utils/database'
import { PushSubscriptionModel } from '../../../../shared/models/push_subscription'
import { UserModel } from '../../../../shared/models/user'
import { assertPublicHttpsUrl } from '../../../../shared/net/public-host'
import { requireWrite } from '../../utils/auth'
import { bodyText } from '../../utils/body-text'

// Register (or reactivate) a Web Push subscription for the current user's browser.
// Idempotent by `endpoint` so re-subscribing the same device just refreshes it.
// Subscribing IS opting in, so it also flips the `push` channel on.
export default defineEventHandler(async (event) => {
  const user = requireWrite(event)
  const body = await readBody<{ endpoint?: unknown, keys?: { p256dh?: unknown, auth?: unknown } }>(event)
  const endpoint = bodyText(body?.endpoint)
  const p256dh = bodyText(body?.keys?.p256dh)
  const auth = bodyText(body?.keys?.auth)
  if (!endpoint || !p256dh || !auth) {
    throw createError({ statusCode: 400, statusMessage: 'Suscripción push inválida' })
  }
  // El navegador manda la URL, pero cualquiera puede escribirla a mano: el cron le hace POST después.
  try {
    assertPublicHttpsUrl(endpoint)
  }
  catch {
    throw createError({ statusCode: 400, statusMessage: 'Suscripción push inválida' })
  }

  await connectToDatabase()
  const userAgent = getRequestHeader(event, 'user-agent')
  await PushSubscriptionModel.updateOne(
    { endpoint },
    {
      $set: {
        userId: user.uid,
        keys: { p256dh, auth },
        active: true,
        failureCount: 0,
        ...(userAgent ? { userAgent } : {}),
      },
    },
    { upsert: true },
  )
  await UserModel.updateOne({ uid: user.uid }, { $set: { 'notificationPrefs.channels.push': true } })

  return { success: true }
})
