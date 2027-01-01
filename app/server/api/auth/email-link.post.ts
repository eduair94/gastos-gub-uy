import { createError, defineEventHandler, readBody } from 'h3'
import { getClientId } from '../../middleware/rateLimit'
import { accountLinkLimits, sendAccountLink } from '../../utils/account-link'
import { assertSameOrigin } from '../../utils/auth'
import { bodyText } from '../../utils/body-text'
import { adminAuth, isFirebaseAdminConfigured } from '../../utils/firebase-admin'
import { createSiteMailer } from '../../utils/site-feedback'
import { tooManyRequests } from '../../utils/too-many-requests'

const mailer = createSiteMailer()
const limits = accountLinkLimits()
/** Un pedido de contraseña tarda lo mismo con cuenta y sin cuenta: el tiempo no dice si existe. */
const RESET_MIN_MS = 2_500

/**
 * Manda el enlace para entrar o el de contraseña nueva. Público: quien lo pide no tiene sesión.
 * Un 5xx le dice al navegador que lo mande Firebase (app/composables/useAuth.ts).
 */
export default defineEventHandler(async (event) => {
  assertSameOrigin(event)
  const body = await readBody<{ kind?: unknown, email?: unknown, locale?: unknown, redirect?: unknown } | null>(event)
  const kind = body?.kind
  if (kind !== 'signin' && kind !== 'reset') throw createError({ statusCode: 400, statusMessage: 'Falta el tipo de enlace' })
  if (!mailer || !isFirebaseAdminConfigured()) throw createError({ statusCode: 503, statusMessage: 'El correo no está disponible.' })

  const [outcome] = await Promise.all([
    sendAccountLink(
      { kind, email: bodyText(body?.email), locale: body?.locale === 'en' ? 'en' : 'es', redirect: body?.redirect, clientId: getClientId(event) },
      { auth: adminAuth(), mailer, limits, siteUrl: String(useRuntimeConfig(event).public.siteUrl).replace(/\/+$/, '') },
    ),
    kind === 'reset' ? new Promise(resolve => setTimeout(resolve, RESET_MIN_MS)) : null,
  ])

  switch (outcome.status) {
    case 'sent': return { success: true }
    case 'invalid-email': throw createError({ statusCode: 400, statusMessage: 'El correo no es válido.' })
    case 'too-many': throw tooManyRequests(event, 600, 'Ya enviamos varios enlaces. Probá más tarde.')
    case 'full': throw createError({ statusCode: 503, statusMessage: 'El correo no está disponible.' })
    case 'failed': throw createError({ statusCode: 502, cause: outcome.cause, statusMessage: 'No pudimos enviar el correo.' })
  }
})
