import { randomUUID } from 'node:crypto'
import { createError, defineEventHandler } from 'h3'
import { renderVerifyEmail } from '../../../../../src/emails/templates'
import { UserModel } from '../../../../../shared/models/user'
import { requireWrite } from '../../../utils/auth'
import { createSiteMailer } from '../../../utils/site-feedback'
import { tooManyRequests } from '../../../utils/too-many-requests'

const RESEND_WAIT_MS = 60_000
const LINK_LIFE_MS = 3 * 24 * 60 * 60_000

const mailer = createSiteMailer()

/**
 * Manda el enlace que confirma el correo de la cuenta. Sale de nuestro dominio y en el idioma de la
 * cuenta. El de Firebase salía de otro dominio: 10 de 13 cuentas con contraseña nunca lo confirmaron.
 */
export default defineEventHandler(async (event) => {
  const { uid } = requireWrite(event)
  const user = await UserModel.findOne({ uid }).select('email emailVerified locale emailVerification').lean()
  if (!user) throw createError({ statusCode: 401, statusMessage: 'No autenticado' })
  if (user.emailVerified) return { success: true, data: { status: 'verified' as const } }
  if (!mailer) throw createError({ statusCode: 503, statusMessage: 'El correo no está disponible.' })

  const waitMs = (user.emailVerification?.sentAt?.getTime() ?? 0) + RESEND_WAIT_MS - Date.now()
  if (waitMs > 0) throw tooManyRequests(event, Math.ceil(waitMs / 1000), 'Ya enviamos el enlace. Esperá un minuto.')

  const token = randomUUID()
  const now = new Date()
  await UserModel.updateOne({ uid }, {
    $set: { emailVerification: { token, email: user.email, sentAt: now, expiresAt: new Date(now.getTime() + LINK_LIFE_MS) } },
  })

  const siteUrl = String(useRuntimeConfig(event).public.siteUrl).replace(/\/+$/, '')
  const prefix = user.locale === 'en' ? '/en' : ''
  const message = renderVerifyEmail({
    verifyUrl: `${siteUrl}${prefix}/auth/verify?token=${token}`,
    appBaseUrl: siteUrl,
    locale: user.locale,
  })
  const sent = await mailer.send({ to: user.email, ...message })
  if (!sent.ok) {
    // Un envío que falló no hace esperar para reintentar.
    await UserModel.updateOne({ uid }, { $unset: { emailVerification: 1 } })
    throw createError({ statusCode: 502, cause: new Error(sent.error), statusMessage: 'No pudimos enviar el correo.' })
  }
  return { success: true, data: { status: 'sent' as const } }
})
