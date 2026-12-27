import { createError } from 'h3'
import type { Auth } from 'firebase-admin/auth'
import { adminAuth } from './firebase-admin'
import { UserModel } from '../../../shared/models/user'
import type { SessionUser } from './auth'

/**
 * Los pedidos que leen la sesión: la API y las páginas. Un archivo no la necesita.
 *
 * Hasta el 24-12-2026 sólo la leía `/api/*`. El servidor armaba cada página como si nadie hubiera
 * iniciado sesión: recargar, abrir la app instalada o entrar a `/app/alertas` desde un correo
 * terminaba en `/login`.
 */
export function usesSession(url: string): boolean {
  const path = url.split('?')[0]!
  if (path.startsWith('/api/')) return true
  // Una extensión tiene alguna letra. `/suppliers/X%2FCHECHE-116.346.864` es una página.
  return !path.startsWith('/_') && !/\.[a-z0-9]*[a-z][a-z0-9]*$/i.test(path)
}

const FIREBASE_WAIT_MS = 2000
const TOO_SLOW = Symbol('too-slow')

/** La respuesta de Firebase, o `TOO_SLOW` si no llega a tiempo. El SDK espera hasta 25 segundos. */
async function within<T>(work: Promise<T>): Promise<T | typeof TOO_SLOW> {
  let timer: NodeJS.Timeout | undefined
  const timeout = new Promise<typeof TOO_SLOW>((resolve) => {
    timer = setTimeout(resolve, FIREBASE_WAIT_MS, TOO_SLOW)
  })
  // Si el tope gana, el rechazo tardío ya no tiene quién lo escuche.
  work.catch(() => {})
  try {
    return await Promise.race([work, timeout])
  }
  finally {
    clearTimeout(timer)
  }
}

/** Los códigos con los que Firebase dice que la sesión terminó. Cualquier otro error es una falla de red o suya. */
const ENDED = new Set([
  'auth/session-cookie-expired', 'auth/session-cookie-revoked', 'auth/id-token-expired', 'auth/id-token-revoked',
  'auth/user-disabled', 'auth/user-not-found',
])

export function sessionEnded(error: unknown): boolean {
  return ENDED.has((error as { code?: string } | null)?.code ?? '')
}

/**
 * La cookie no vale: la sesión terminó o la firma es falsa.
 *
 * Firebase usa el mismo código cuando no pudo bajar las claves de Google. Ese caso sólo se distingue
 * por el texto, y no dice nada sobre la cookie.
 */
export function sessionRefused(error: unknown): boolean {
  const { code, message } = (error ?? {}) as { code?: string, message?: string }
  return sessionEnded(error) || (code === 'auth/argument-error' && !/public keys|making request/i.test(message ?? ''))
}

/**
 * La respuesta cuando Firebase no acepta el token de un inicio de sesión.
 *
 * Con un 401 el navegador olvida la cuenta: vale para una sesión terminada y para un token que no es
 * de Firebase. Una caída de Firebase no es motivo para eso y contesta 503. Tampoco lo es un servidor
 * configurado con otro proyecto de Firebase que el navegador: ahí se rechazan todos los tokens buenos.
 */
export function idTokenError(cause: unknown, project: { web?: string | null, admin?: string | null } = {}) {
  const mismatch = Boolean(project.web && project.admin && project.web !== project.admin)
  return sessionRefused(cause) && !mismatch
    ? createError({ statusCode: 401, statusMessage: 'La sesión terminó' })
    : createError({ statusCode: 503, cause, statusMessage: 'No pudimos confirmar tu cuenta. Probá de nuevo en un minuto.' })
}

const VERIFIED_MS = 60_000
const UNCONFIRMED_MS = 10_000
const MAX_VERIFIED = 500
const verified = new Map<string, { uid: string, until: number }>()

function remember(cookie: string, uid: string, life: number): string {
  if (verified.size >= MAX_VERIFIED) verified.delete(verified.keys().next().value!)
  verified.set(cookie, { uid, until: Date.now() + life })
  return uid
}

/**
 * El dueño de una cookie de sesión válida. Firebase confirma por red que la sesión no fue revocada:
 * una página y sus subpedidos comparten esa respuesta durante un minuto.
 *
 * Una lectura no depende de que Firebase conteste. Si tarda o falla, alcanza con la firma de la
 * cookie, y esa respuesta dura diez segundos. Una escritura siempre espera la confirmación.
 */
export async function sessionUid(
  cookie: string, use: 'read' | 'write', auth: Pick<Auth, 'verifySessionCookie'> = adminAuth(),
): Promise<string> {
  const known = verified.get(cookie)
  if (use === 'read' && known && known.until > Date.now()) return known.uid
  verified.delete(cookie)

  if (use === 'write') return remember(cookie, (await auth.verifySessionCookie(cookie, true)).uid, VERIFIED_MS)

  const confirmed = await within(auth.verifySessionCookie(cookie, true)).catch((error: unknown) => {
    if (sessionEnded(error)) throw error
    return TOO_SLOW as typeof TOO_SLOW
  })
  if (confirmed !== TOO_SLOW) return remember(cookie, confirmed.uid, VERIFIED_MS)

  // La firma también puede necesitar la red: las claves públicas de Google vencen.
  const signed = await within(auth.verifySessionCookie(cookie, false))
  if (signed === TOO_SLOW) throw new Error('Firebase no contesta')
  return remember(cookie, signed.uid, UNCONFIRMED_MS)
}

/**
 * Cerrar sesión vale en el acto en este worker. El otro puede aceptar una copia de la cookie en
 * lecturas durante un minuto: el navegador ya borró la suya, y toda escritura vuelve a confirmar.
 */
export function forgetSession(cookie: string): void {
  verified.delete(cookie)
}

const RECHECK_MS = 5 * 60_000
const recheckedAt = new Map<string, number>()

/**
 * Copia la verificación del correo que Firebase ya tiene.
 *
 * El dato sólo se copiaba al iniciar sesión, y la sesión dura dos semanas. Quien verificaba después
 * de registrarse seguía «sin verificar» y no recibía ningún aviso.
 */
export async function withVerifiedEmail<T extends Pick<SessionUser, 'uid' | 'email' | 'emailVerified'>>(user: T): Promise<T> {
  if (user.emailVerified || Date.now() - (recheckedAt.get(user.uid) ?? 0) < RECHECK_MS) return user
  recheckedAt.set(user.uid, Date.now())
  try {
    const account = await within(adminAuth().getUser(user.uid))
    // La marca vale para una dirección: Firebase puede tener otra más nueva que la de esta cuenta.
    if (account === TOO_SLOW || !account.emailVerified || account.email?.toLowerCase() !== user.email) return user
    await UserModel.updateOne({ uid: user.uid, email: user.email }, { $set: { emailVerified: true } })
    return { ...user, emailVerified: true }
  }
  catch (error) {
    console.warn('[session] no se pudo leer la verificación del correo:', (error as Error).message)
    return user
  }
}
