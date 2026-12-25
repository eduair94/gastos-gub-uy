import { randomUUID } from 'node:crypto'
import { createError, defineEventHandler, readBody, setCookie } from 'h3'
import { connectToDatabase } from '../../utils/database'
import { UserModel } from '../../../../shared/models/user'
import { adminAuth, isFirebaseAdminConfigured, SESSION_COOKIE, SESSION_MAX_AGE_MS } from '../../utils/firebase-admin'
import { assertSameOrigin, toPublicUser } from '../../utils/auth'
import { releaseEmail } from '../../utils/delete-account'
import { bodyText } from '../../utils/body-text'
import { sessionEnded } from '../../utils/session'

// Exchanges a freshly-obtained Firebase ID token for an httpOnly SSR session
// cookie, and upserts the Mongo user (the system of record). Called by the client
// right after any sign-in (email/password, Google, magic link).
export default defineEventHandler(async (event) => {
  assertSameOrigin(event)

  // Defence in depth: the auth UI is hidden when Firebase isn't configured, but a
  // direct POST should get a clean "unavailable" rather than a 500 from adminAuth().
  if (!isFirebaseAdminConfigured()) {
    throw createError({ statusCode: 503, statusMessage: 'La autenticación no está disponible.' })
  }

  const body = await readBody<{
    idToken?: unknown
    newsletterOptIn?: boolean
    /** El idioma de la página donde se creó la cuenta: en ese idioma salen sus avisos. */
    locale?: string
    newsletterSource?: 'registration' | 'login'
  }>(event)
  const idToken = bodyText(body?.idToken)
  if (!idToken) {
    throw createError({ statusCode: 400, statusMessage: 'Falta idToken' })
  }

  const auth = adminAuth()
  const decoded = await auth.verifyIdToken(idToken, true).catch((cause: unknown) => {
    // Con un 401 el navegador olvida la cuenta. Una caída de Firebase no es motivo para eso.
    if (sessionEnded(cause)) throw createError({ statusCode: 401, statusMessage: 'La sesión terminó' })
    throw createError({ statusCode: 503, cause, statusMessage: 'No pudimos confirmar tu cuenta. Probá de nuevo en un minuto.' })
  })

  const sessionCookie = await auth.createSessionCookie(idToken, { expiresIn: SESSION_MAX_AGE_MS })

  await connectToDatabase()

  const provider = decoded.firebase?.sign_in_provider
  const email = (decoded.email || '').toLowerCase()
  const known = await UserModel.findOne({ uid: decoded.uid }).select('email emailVerified').lean()
  if (email && known?.email !== email) await releaseEmail(email, decoded.uid, auth)
  const set: Record<string, unknown> = {
    email,
    // El token del navegador puede ser anterior a la confirmación y no la deshace. Una dirección
    // nueva sí: la marca vale para la dirección que se confirmó, no para la cuenta.
    emailVerified: Boolean(decoded.email_verified) || (known?.email === email && known.emailVerified),
    lastLoginAt: new Date(),
  }
  if (decoded.name) set.displayName = decoded.name
  if (decoded.picture) set.photoURL = decoded.picture
  if (body.newsletterOptIn === true) {
    set['newsletter.subscribed'] = true
    set['newsletter.subscribedAt'] = new Date()
    set['newsletter.source'] = body.newsletterSource === 'registration' ? 'registration' : 'login'
  }

  const update: Record<string, unknown> = {
    $set: set,
    ...(provider ? { $addToSet: { providers: provider } } : {}),
    $setOnInsert: {
      role: 'user',
      locale: body.locale === 'en' ? 'en' : 'es',
      status: 'active',
      notificationPrefs: { enabled: true, frequency: 'instant' },
      unsubscribeToken: randomUUID(),
      watchCount: 0,
    },
    ...(body.newsletterOptIn === true ? { $unset: { 'newsletter.unsubscribedAt': 1 } } : {}),
  }

  const user = await UserModel.findOneAndUpdate(
    { uid: decoded.uid },
    update,
    { upsert: true, returnDocument: 'after' },
  ).lean()

  setCookie(event, SESSION_COOKIE, sessionCookie, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: Math.floor(SESSION_MAX_AGE_MS / 1000),
  })

  return { success: true, data: toPublicUser(user as Record<string, unknown>) }
})
