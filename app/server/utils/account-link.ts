/**
 * El enlace para entrar sin contraseña y el de contraseña nueva. Firebase arma el enlace y el sitio lo manda,
 * con su dominio y su diseño.
 *
 * Cualquiera puede pedir un enlace para la dirección de otra persona. Los topes evitan llenarle el buzón
 * y cuidan la reputación del dominio.
 */
import type { Auth } from 'firebase-admin/auth'
import { renderResetEmail, renderSignInEmail } from '../../../src/emails/templates'
import { EMAIL_MAX, EMAIL_RE } from '../../../shared/feedback/site-feedback'
import type { Mailer } from '../../../src/services/mailer'
import { safeRedirect } from '../../utils/safe-redirect'
import { Limiter } from './limiter'

const HOUR_MS = 60 * 60_000
const DAY_MS = 24 * HOUR_MS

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
  | { status: 'sent' | 'invalid-email' | 'too-many' | 'full' }
  | { status: 'failed', cause: unknown }

export function accountLinkLimits() {
  return {
    addressBurst: new Limiter(3, 10 * 60_000),
    addressDay: new Limiter(10, DAY_MS),
    // Una red móvil comparte la IP entre muchas personas.
    client: new Limiter(20, HOUR_MS),
    // Pasado este tope manda Firebase, que tiene los suyos.
    everyone: new Limiter(300, DAY_MS),
  }
}

async function firebaseLink(req: AccountLinkRequest, email: string, deps: AccountLinkDeps): Promise<string> {
  if (req.kind === 'reset') return deps.auth.generatePasswordResetLink(email)
  const prefix = req.locale === 'en' ? '/en' : ''
  const back = safeRedirect(req.redirect, `${prefix}/app`).slice(0, 500)
  return deps.auth.generateSignInWithEmailLink(email, {
    url: `${deps.siteUrl}${prefix}/auth/callback?redirect=${encodeURIComponent(back)}`,
    handleCodeInApp: true,
  })
}

/** Una cuenta que no puede cambiar su contraseña. Quien pide no tiene que enterarse. */
async function cannotReset(email: string, deps: AccountLinkDeps): Promise<boolean> {
  try {
    return (await deps.auth.getUserByEmail(email)).disabled
  }
  catch (error) {
    if ((error as { code?: string }).code === 'auth/user-not-found') return true
    throw error
  }
}

export async function sendAccountLink(req: AccountLinkRequest, deps: AccountLinkDeps): Promise<AccountLinkOutcome> {
  const email = req.email.trim().toLowerCase()
  if (email.length > EMAIL_MAX || !EMAIL_RE.test(email)) return { status: 'invalid-email' }

  const { addressBurst, addressDay, client, everyone } = deps.limits
  if (req.clientId !== null && !client.allow(req.clientId)) return { status: 'too-many' }
  if (!addressBurst.allow(email) || !addressDay.allow(email)) return { status: 'too-many' }
  if (!everyone.allow('todos')) return { status: 'full' }

  try {
    if (req.kind === 'reset' && await cannotReset(email, deps)) return { status: 'sent' }
    const link = new URL(await firebaseLink(req, email, deps))
    // La página de Firebase que abre el enlace sale en este idioma.
    link.searchParams.set('lang', req.locale)
    const render = req.kind === 'reset' ? renderResetEmail : renderSignInEmail
    const sent = await deps.mailer.send({ to: email, ...render({ url: link.toString(), appBaseUrl: deps.siteUrl, locale: req.locale }) })
    return sent.ok ? { status: 'sent' } : { status: 'failed', cause: new Error(sent.error ?? 'correo sin configurar') }
  }
  catch (cause) {
    return { status: 'failed', cause }
  }
}
