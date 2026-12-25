import { createError, defineEventHandler, getRouterParam } from 'h3'
import { isValidObjectId } from 'mongoose'
import { connectToDatabase } from '../../../../utils/database'
import { WebhookSubscriptionModel } from '../../../../../../shared/models/webhook_subscription'
import { postToPublicUrl } from '../../../../../../shared/net/public-host'
import { WEBHOOK_HEALTHY } from '../../../../../../shared/webhooks/health'
import { signPayload } from '../../../../../../shared/webhooks/sign'
import { requireWrite } from '../../../../utils/auth'

// Send a sample event to the subscription's URL so the integrator can confirm
// their receiver works. Does not persist a delivery. Returns the target's status.
// Una prueba correcta reactiva una suscripción apagada: el destino ya volvió a contestar.
export default defineEventHandler(async (event) => {
  const user = requireWrite(event)
  const id = getRouterParam(event, 'id')
  if (!id || !isValidObjectId(id)) {
    throw createError({ statusCode: 404, statusMessage: 'Webhook no encontrado' })
  }

  await connectToDatabase()
  const sub = await WebhookSubscriptionModel.findOne({ _id: id, userId: user.uid }).lean()
  if (!sub) {
    throw createError({ statusCode: 404, statusMessage: 'Webhook no encontrado' })
  }

  const body = JSON.stringify({
    event: 'ping',
    delivery: `test-${id}`,
    data: { message: 'Test event from Con la tuya, contribuyente webhooks', subscriptionId: id },
  })
  const signature = signPayload(sub.secret, body)

  try {
    const data = await postToPublicUrl(sub.url, body, {
      'content-type': 'application/json',
      'x-gastosgub-event': 'ping',
      'x-gastosgub-delivery': `test-${id}`,
      'x-gastosgub-signature': signature,
    }, 5000)
    if (data.ok) await WebhookSubscriptionModel.updateOne({ _id: sub._id }, WEBHOOK_HEALTHY)
    return { success: true, data }
  }
  catch (e) {
    return { success: false, data: { ok: false, error: e instanceof Error ? e.message : 'delivery failed' } }
  }
})
