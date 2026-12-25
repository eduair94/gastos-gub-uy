import { createError, defineEventHandler, deleteCookie, getCookie, readBody } from 'h3'
import { assertSameOrigin, getApiKey, requireUser } from '../../utils/auth'
import { bodyText } from '../../utils/body-text'
import { deleteAccount } from '../../utils/delete-account'
import { SESSION_COOKIE } from '../../utils/firebase-admin'
import { forgetSession } from '../../utils/session'

/** Borra la cuenta de quien la pide. Pide el correo escrito: un clic solo no alcanza para algo que no vuelve. */
export default defineEventHandler(async (event) => {
  if (getApiKey(event)) throw createError({ statusCode: 403, statusMessage: 'La cuenta se borra desde el sitio, no con una clave de API' })
  assertSameOrigin(event)
  const user = requireUser(event)

  const typed = bodyText((await readBody<{ email?: unknown }>(event).catch(() => null))?.email).trim().toLowerCase()
  if (!typed || typed !== user.email) throw createError({ statusCode: 400, statusMessage: 'El correo no coincide con el de tu cuenta.' })

  await deleteAccount(user.uid).catch((cause: unknown) => {
    throw createError({ statusCode: 502, statusMessage: 'No pudimos borrar la cuenta. Probá de nuevo.', cause })
  })

  const cookie = getCookie(event, SESSION_COOKIE)
  if (cookie) forgetSession(cookie)
  deleteCookie(event, SESSION_COOKIE, { path: '/' })
  return { success: true }
})
