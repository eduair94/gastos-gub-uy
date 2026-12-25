import { createError, defineEventHandler, readBody } from 'h3'
import { connectToDatabase } from '../../../utils/database'
import { WEBHOOK_SUBSCRIPTION_CAP, WebhookSubscriptionModel } from '../../../../../shared/models/webhook_subscription'
import type { IWebhookFilters } from '../../../../../shared/types/monitor'
import { assertPublicHttpsUrl } from '../../../../../shared/net/public-host'
import { parseWebhookFilters, WEBHOOK_EVENTS } from '../../../../../shared/webhooks/filters'
import { generateWebhookSecret } from '../../../../../shared/webhooks/sign'
import { requireWrite } from '../../../utils/auth'

// Create a webhook subscription (REST Hook subscribe). Returns the signing
// `secret` once. Requires a write-scoped API key or the web session.
export default defineEventHandler(async (event) => {
  const user = requireWrite(event)
  const apiKey = event.context.apiKey as { id: string } | null
  const body = await readBody<{ url?: unknown, events?: unknown, filters?: unknown }>(event)

  const url = typeof body?.url === 'string' ? body.url.trim() : ''
  try {
    assertPublicHttpsUrl(url)
  }
  catch (e) {
    throw createError({ statusCode: 400, statusMessage: e instanceof Error ? e.message : 'URL inválida' })
  }

  const requested = Array.isArray(body?.events) ? body.events.map(String) : []
  const events = WEBHOOK_EVENTS.filter(e => requested.includes(e))
  if (events.length === 0) {
    throw createError({ statusCode: 400, statusMessage: `Elegí al menos un evento: ${WEBHOOK_EVENTS.join(', ')}` })
  }

  let filters: IWebhookFilters | undefined
  try {
    filters = parseWebhookFilters(body?.filters, events)
  }
  catch (e) {
    throw createError({ statusCode: 400, statusMessage: e instanceof Error ? e.message : 'Filtros inválidos' })
  }

  await connectToDatabase()
  const count = await WebhookSubscriptionModel.countDocuments({ userId: user.uid })
  if (count >= WEBHOOK_SUBSCRIPTION_CAP) {
    throw createError({ statusCode: 409, statusMessage: `Alcanzaste el máximo de ${WEBHOOK_SUBSCRIPTION_CAP} webhooks.` })
  }

  const secret = generateWebhookSecret()
  const sub = await WebhookSubscriptionModel.create({
    userId: user.uid,
    apiKeyId: apiKey?.id,
    url,
    events,
    filters,
    secret,
  })

  return {
    success: true,
    data: {
      id: String(sub._id),
      url: sub.url,
      events: sub.events,
      filters: sub.filters ?? null,
      active: sub.active,
      secret, // shown once
    },
  }
})
