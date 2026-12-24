import { createError, defineEventHandler, getRequestHeader, readBody, setResponseHeaders } from 'h3'
import { connectToDatabase } from '../utils/database'
import { assertSameOrigin, getUser } from '../utils/auth'
import { getClientId } from '../middleware/rateLimit'
import { tooManyRequests } from '../utils/too-many-requests'
import {
  createFeedbackLimits,
  createFeedbackMailer,
  feedbackDestination,
  submitSiteFeedback,
} from '../utils/site-feedback'
import { SiteFeedbackModel } from '../../../shared/models/site_feedback'
import type { FeedbackInput } from '../../../shared/feedback/site-feedback'

// El buzón del sitio: "Enviar una sugerencia" y "Reportar un error" (components/FeedbackDialog.vue).
// Anónimo. Guarda en `site_feedback` y avisa por correo al equipo con Reply-To = quien escribió.
// El orden y los topes están en server/utils/site-feedback.ts.

const limits = createFeedbackLimits()
const mailer = createFeedbackMailer()
const to = feedbackDestination()
if (!mailer) console.warn('[site-feedback] RESEND_API_KEY not set: messages are stored, not emailed')

export default defineEventHandler(async (event) => {
  setResponseHeaders(event, {
    'cache-control': 'no-store',
    'x-robots-tag': 'noindex',
  })
  assertSameOrigin(event)

  const body = await readBody<FeedbackInput>(event).catch(() => null)
  if (!body || typeof body !== 'object') {
    throw createError({ statusCode: 400, statusMessage: 'Invalid feedback: body' })
  }

  const config = useRuntimeConfig(event)
  const user = getUser(event)
  const result = await submitSiteFeedback(
    body,
    {
      clientKey: getClientId(event),
      userAgent: getRequestHeader(event, 'user-agent') ?? null,
      userId: user?.uid ?? null,
    },
    {
      async store(doc) {
        await connectToDatabase()
        await SiteFeedbackModel.create({
          ...doc,
          email: doc.email ?? undefined,
          userId: doc.userId ?? undefined,
          tech: doc.tech ?? undefined,
          userAgent: doc.userAgent ?? undefined,
          appVersion: doc.appVersion ?? undefined,
          status: 'open',
          emailed: false,
        })
      },
      async markEmailed(ticketId, sent) {
        await SiteFeedbackModel.updateOne(
          { ticketId },
          sent.ok ? { $set: { emailed: true } } : { $set: { emailError: String(sent.error ?? 'skipped').slice(0, 300) } },
        )
      },
      mailer,
      to,
      siteUrl: String(config.public.siteUrl || 'https://conlatuya.checkleaked.cc'),
      appVersion: String(config.buildCommit || '') || null,
      limits,
    },
  )

  if (result.status === 'rate_limited') {
    throw tooManyRequests(event, 60, 'Too many messages')
  }
  if (result.status === 'invalid') {
    throw createError({ statusCode: 400, statusMessage: `Invalid feedback: ${result.error}` })
  }
  return { success: true, data: { ticketId: result.ticketId } }
})
