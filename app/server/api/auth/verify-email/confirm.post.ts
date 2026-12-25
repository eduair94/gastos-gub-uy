import { createError, defineEventHandler, readBody } from 'h3'
import { UserModel } from '../../../../../shared/models/user'
import { assertSameOrigin } from '../../../utils/auth'
import { bodyText } from '../../../utils/body-text'
import { connectToDatabase } from '../../../utils/database'
import { adminAuth, isFirebaseAdminConfigured } from '../../../utils/firebase-admin'

/** Confirma el correo con el token del enlace. No pide sesión: el correo se abre en otro dispositivo. */
export default defineEventHandler(async (event) => {
  assertSameOrigin(event)
  const token = bodyText((await readBody<{ token?: unknown }>(event).catch(() => null))?.token)
  if (!token) throw createError({ statusCode: 400, statusMessage: 'Falta token' })
  if (!isFirebaseAdminConfigured()) throw createError({ statusCode: 503, statusMessage: 'La autenticación no está disponible.' })

  await connectToDatabase()
  const user = await UserModel.findOne({
    'emailVerification.token': token,
    'emailVerification.expiresAt': { $gt: new Date() },
  }).select('uid email emailVerification').lean()
  // El enlace confirma la dirección a la que se mandó, no una que la cuenta tenga después.
  if (!user || user.emailVerification?.email !== user.email) return { success: true, data: { verified: false } }

  // Firebase primero: cada inicio de sesión copia su dato, y sin esto lo volvería a «sin verificar».
  await adminAuth().updateUser(user.uid, { emailVerified: true })
  await UserModel.updateOne({ uid: user.uid }, { $set: { emailVerified: true }, $unset: { emailVerification: 1 } })
  return { success: true, data: { verified: true } }
})
