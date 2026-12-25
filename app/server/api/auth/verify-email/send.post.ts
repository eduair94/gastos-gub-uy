import { randomUUID } from 'node:crypto'
import { createError, defineEventHandler } from 'h3'
import { renderVerifyEmail } from '../../../../../src/emails/templates'
import { UserModel } from '../../../../../shared/models/user'
import { requireWrite } from '../../../utils/auth'
import { createSiteMailer } from '../../../utils/site-feedback'
import { tooManyRequests } from '../../../utils/too-many-requests'

const RESEND_WAIT_MS = 60_000
const DAY_MS = 24 * 60 * 60_000
const MAX_PER_DAY = 5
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

  // Cualquiera puede registrar la dirección de otra persona: los topes evitan llenarle el buzón.
  const now = new Date()
  const previous = user.emailVerification
  const sentToday = (previous?.sentAt ?? []).filter(at => now.getTime() - at.getTime() < DAY_MS)
  if (sentToday.length >= MAX_PER_DAY) {
    throw tooManyRequests(event, 60 * 60, 'Ya enviamos varios enlaces hoy. Probá mañana.')
  }

  // Pedir el enlace otra vez no anula el que ya está en el buzón.
  const reusable = previous?.email === user.email && previous.expiresAt > now
  const token = reusable ? previous.token : randomUUID()
  // El filtro reserva el turno: de dos pedidos a la vez, sólo uno manda el correo.
  const claimed = await UserModel.updateOne(
    { uid, 'emailVerification.sentAt': { $not: { $gt: new Date(now.getTime() - RESEND_WAIT_MS) } } },
    {
      $set: {
        emailVerification: {
          token, email: user.email, sentAt: [...sentToday, now], expiresAt: new Date(now.getTime() + LINK_LIFE_MS),
        },
      },
    },
  )
  if (!claimed.matchedCount) throw tooManyRequests(event, 60, 'Ya enviamos el enlace. Esperá un minuto.')

  const siteUrl = String(useRuntimeConfig(event).public.siteUrl).replace(/\/+$/, '')
  const prefix = user.locale === 'en' ? '/en' : ''
  const message = renderVerifyEmail({
    verifyUrl: `${siteUrl}${prefix}/auth/verify?token=${token}`,
    appBaseUrl: siteUrl,
    locale: user.locale,
  })
  const sent = await mailer.send({ to: user.email, ...message })
  if (!sent.ok) {
    // Un envío que falló no hace esperar. El enlace queda: un tiempo agotado no prueba que no salió.
    await UserModel.updateOne({ uid }, { $pull: { 'emailVerification.sentAt': now } })
    throw createError({ statusCode: 502, cause: new Error(sent.error), statusMessage: 'No pudimos enviar el correo.' })
  }
  return { success: true, data: { status: 'sent' as const } }
})
