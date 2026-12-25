import { adminAuth } from './firebase-admin'
import { UserModel } from '../../../shared/models/user'
import type { SessionUser } from './auth'

/**
 * Los pedidos que leen la sesión: la API y las páginas. Un archivo no la necesita.
 *
 * Hasta el 25-12-2026 sólo la leía `/api/*`. El servidor armaba cada página como si nadie hubiera
 * iniciado sesión: recargar, abrir la app instalada o entrar a `/app/alertas` desde un correo
 * terminaba en `/login`.
 */
export function usesSession(url: string): boolean {
  const path = url.split('?')[0]!
  if (path.startsWith('/api/')) return true
  return !path.startsWith('/_') && !/\.[a-z0-9]+$/i.test(path)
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

const VERIFIED_MS = 60_000
const MAX_VERIFIED = 500
const verified = new Map<string, { uid: string, until: number }>()

/**
 * El dueño de una cookie de sesión válida. Firebase confirma por red que la sesión no fue revocada:
 * una página y sus subpedidos comparten esa respuesta durante un minuto.
 */
export async function sessionUid(cookie: string, use: 'page' | 'read' | 'write'): Promise<string> {
  const known = verified.get(cookie)
  if (use !== 'write' && known && known.until > Date.now()) return known.uid
  verified.delete(cookie)
  const checked = adminAuth().verifySessionCookie(cookie, true)
  // Una página no espera a Google: pasado el tope, alcanza con la firma. La API sí confirma.
  const answer = use === 'page' ? await within(checked) : await checked
  if (answer === TOO_SLOW) return (await adminAuth().verifySessionCookie(cookie, false)).uid
  const { uid } = answer
  if (verified.size >= MAX_VERIFIED) verified.delete(verified.keys().next().value!)
  verified.set(cookie, { uid, until: Date.now() + VERIFIED_MS })
  return uid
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
