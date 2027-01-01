/**
 * El enlace para entrar sin contraseña y el de contraseña nueva. Firebase arma el enlace y el sitio lo manda,
 * con su dominio y su diseño.
 *
 * ATENCIÓN: un tope nunca le niega el enlace a nadie. Cualquiera puede gastar el tope de otra persona, y esa
 * persona se quedaría afuera de su cuenta. Pasado un tope, el navegador se lo pide a Firebase, que tiene los suyos.
 * Los topes cuidan la cuota de Resend, que comparten las alertas, y la reputación del dominio.
 */
import type { Auth } from 'firebase-admin/auth'
import { renderResetEmail, renderSignInEmail } from '../../../src/emails/templates'
import { EMAIL_MAX, EMAIL_RE } from '../../../shared/feedback/site-feedback'
import type { Mailer } from '../../../src/services/mailer'
import { safeRedirect } from '../../utils/safe-redirect'
import { Limiter } from './limiter'
import { TOO_SLOW, within } from './within'

const HOUR_MS = 60 * 60_000
const DAY_MS = 24 * HOUR_MS
/** El SDK de Firebase espera 25 s por intento. Nadie mira tanto tiempo un botón que gira. */
const FIREBASE_WAIT_MS = 4_000
/** Después de un correo que no salió, las contraseñas van por Firebase durante este tiempo. */
const MAIL_DOWN_MS = 5 * 60_000
const MAX_PATH = 2_000

export interface AccountLinkRequest {
  kind: 'signin' | 'reset'
  email: string
  locale: 'es' | 'en'
  /** La página que pedía la cuenta. */
  redirect?: unknown
  /** La IP de quien pide, o `null` si el pedido no pasó por el borde. */
  clientId: string | null
}

export interface AccountLinkDeps {
  auth: Pick<Auth, 'generateSignInWithEmailLink' | 'generatePasswordResetLink' | 'getUserByEmail'>
  mailer: Mailer
  siteUrl: string
  limits: ReturnType<typeof accountLinkLimits>
}

export type AccountLinkOutcome =
  | { status: 'sent' | 'invalid-email' | 'use-firebase' }
  | { status: 'failed', cause: unknown }

export function accountLinkLimits() {
  return {
    addressBurst: new Limiter(3, 10 * 60_000),
    addressDay: new Limiter(10, DAY_MS),
    client: new Limiter(20, HOUR_MS),
    // Por worker. Resend regala 3.000 correos por mes, y son dos workers: esto gasta como mucho 1.200.
    everyone: new Limiter(20, DAY_MS),
    mailDownUntil: 0,
  }
}

/** `ana+1@gmail.com` y `a.na@gmail.com` llegan al mismo buzón: cuentan juntas. El correo sale a la dirección escrita. */
export function mailboxKey(email: string): string {
  const [local = '', domain = ''] = email.split('@')
  const base = local.split('+')[0]!
  return `${/^(gmail|googlemail)\.com$/.test(domain) ? base.replace(/\./g, '') : base}@${domain}`
}

/** Una conexión IPv6 tiene un /64 entero: cuenta la red, no cada dirección. */
export function clientKey(ip: string): string {
  if (!ip.includes(':') || ip.includes('.')) return ip
  const [head = '', tail] = ip.toLowerCase().split('::')
  const left = head ? head.split(':') : []
  const right = tail ? tail.split(':') : []
  const groups = tail === undefined ? left : [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right]
  return groups.slice(0, 4).map(g => g.replace(/^0+(?=.)/, '')).join(':')
}

async function inTime<T>(work: Promise<T>): Promise<T> {
  const result = await within(work, FIREBASE_WAIT_MS)
  if (result === TOO_SLOW) throw new Error('Firebase no contesta')
  return result as T
}

async function firebaseLink(req: AccountLinkRequest, email: string, deps: AccountLinkDeps): Promise<string> {
  if (req.kind === 'reset') return inTime(deps.auth.generatePasswordResetLink(email))
  const prefix = req.locale === 'en' ? '/en' : ''
  const home = `${prefix}/app`
  const asked = safeRedirect(req.redirect, home)
  const back = asked.length > MAX_PATH ? home : asked
  return inTime(deps.auth.generateSignInWithEmailLink(email, {
    url: `${deps.siteUrl}${prefix}/auth/callback?redirect=${encodeURIComponent(back)}`,
    handleCodeInApp: true,
  }))
}

/** Una cuenta que no puede cambiar su contraseña. Quien pide no tiene que enterarse. */
async function cannotReset(email: string, deps: AccountLinkDeps): Promise<boolean> {
  try {
    return (await inTime(deps.auth.getUserByEmail(email))).disabled
  }
  catch (error) {
    if ((error as { code?: string }).code === 'auth/user-not-found') return true
    throw error
  }
}

export async function sendAccountLink(req: AccountLinkRequest, deps: AccountLinkDeps): Promise<AccountLinkOutcome> {
  const email = req.email.trim().toLowerCase()
  if (email.length > EMAIL_MAX || !EMAIL_RE.test(email)) return { status: 'invalid-email' }

  const { limits } = deps
  const mailbox = mailboxKey(email)
  const allowed = (req.clientId === null || limits.client.allow(clientKey(req.clientId)))
    && limits.addressBurst.allow(mailbox) && limits.addressDay.allow(mailbox) && limits.everyone.allow('todos')
  if (!allowed) return { status: 'use-firebase' }
  // Sin correo, sólo fallaría el pedido de una cuenta que existe. Esa diferencia la delata.
  if (req.kind === 'reset' && Date.now() < limits.mailDownUntil) return { status: 'use-firebase' }

  try {
    if (req.kind === 'reset' && await cannotReset(email, deps)) return { status: 'sent' }
    const link = new URL(await firebaseLink(req, email, deps))
    // La página de Firebase que abre el enlace sale en este idioma.
    link.searchParams.set('lang', req.locale)
    const render = req.kind === 'reset' ? renderResetEmail : renderSignInEmail
    const sent = await deps.mailer.send({ to: email, ...render({ url: link.toString(), appBaseUrl: deps.siteUrl, locale: req.locale }) })
    if (sent.ok) return { status: 'sent' }
    limits.mailDownUntil = Date.now() + MAIL_DOWN_MS
    return { status: 'failed', cause: new Error(sent.error ?? 'correo sin configurar') }
  }
  catch (cause) {
    return { status: 'failed', cause }
  }
}
