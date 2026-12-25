import { defineEventHandler, getCookie, setResponseHeader } from 'h3'
import { connectToDatabase } from '../utils/database'
import { UserModel } from '../../../shared/models/user'
import { isFirebaseAdminConfigured, SESSION_COOKIE } from '../utils/firebase-admin'
import { sessionUid, usesSession, withVerifiedEmail } from '../utils/session'
import { toPublicUser, type SessionUser } from '../utils/auth'

/**
 * Resolves the session cookie into `event.context.user` (a lean Mongo user doc)
 * for every API request and every page. Never throws — unauthenticated requests simply
 * get `context.user = null`; route handlers opt into protection via requireUser().
 *
 * Runs before rateLimit.ts and ssrConcurrency.ts (alphabetical middleware order), so the
 * user is available to every handler.
 */
export default defineEventHandler(async (event) => {
  const url = event.node.req.url || ''
  if (!usesSession(url)) return

  // An API key already resolved the user in apiAuth.ts — don't let cookie auth
  // clobber it (this handler runs second, alphabetically after apiAuth).
  if (event.context.apiKey) return

  event.context.user = null

  const cookie = getCookie(event, SESSION_COOKIE)
  if (!cookie || !isFirebaseAdminConfigured()) return

  // La respuesta depende de quien pregunta: ninguna caché compartida puede guardarla.
  const isPage = !url.startsWith('/api/')
  if (isPage) setResponseHeader(event, 'cache-control', 'private, no-cache')

  try {
    const uid = await sessionUid(cookie, isPage ? 'page' : event.method === 'GET' || event.method === 'HEAD' ? 'read' : 'write')
    await connectToDatabase()
    const user = await UserModel.findOne({ uid }).lean() as unknown as SessionUser | null
    event.context.user = user && await withVerifiedEmail(user)
    // plugins/auth.server.ts lo manda en el HTML: sólo los campos públicos, con las fechas como texto.
    event.context.publicUser = user && JSON.parse(JSON.stringify(toPublicUser(event.context.user)))
  }
  catch {
    // Expired/revoked/invalid cookie, or admin misconfig — treat as anonymous.
    event.context.user = null
  }
})
