/**
 * El núcleo de `POST /api/site-feedback`, sin h3 ni Mongo: la ruta le pasa sus dependencias y la
 * prueba (tests/unit/site-feedback.test.ts) le pasa dobles.
 *
 * Orden fijo:
 *  1. Un envío automático (trampa o menos de 2 s) contesta "recibido" y no se guarda.
 *  2. Tope por conexión: 5 por minuto y 30 por día. La clave vive en memoria; la IP no se guarda.
 *  3. Validación con shared/feedback/site-feedback.ts, el mismo módulo del formulario.
 *  4. Se GUARDA primero. Si la base falla, el pedido falla y la persona reintenta con su texto.
 *  5. Después va el aviso por correo, con tope por hora. Un correo que falla nunca falla el pedido.
 */
import { randomBytes } from 'node:crypto'
import type { Mailer, MailResult } from '../../../src/services/mailer'
import {
  feedbackEmail,
  looksAutomated,
  makeTicketId,
  sanitizeFeedback,
  type FeedbackError,
  type FeedbackInput,
  type FeedbackKind,
  type FeedbackRecord,
} from '../../../shared/feedback/site-feedback'
import { loadRepoEnvKeys } from '../../../shared/utils/repo-env'

/**
 * La dirección que el sitio ya publica en /about y en /.well-known/security.txt. FEEDBACK_TO_EMAIL
 * en el `.env` del servidor la cambia sin tocar el código.
 */
const PUBLIC_CONTACT_EMAIL = 'shellixs750@gmail.com'

/** Ventana fija por clave. El estado es por worker de pm2: con dos workers el techo real es el doble. */
export class FixedWindow {
  private readonly hits = new Map<string, { count: number, resetAt: number }>()

  constructor(private readonly max: number, private readonly windowMs: number) {}

  /** Cuenta un intento. False cuando la clave ya llegó al tope de su ventana. */
  hit(key: string, now: number): boolean {
    if (this.hits.size > 5000) {
      for (const [k, v] of this.hits) if (now > v.resetAt) this.hits.delete(k)
    }
    const entry = this.hits.get(key)
    if (!entry || now > entry.resetAt) {
      this.hits.set(key, { count: 1, resetAt: now + this.windowMs })
      return true
    }
    if (entry.count >= this.max) return false
    entry.count++
    return true
  }
}

export interface FeedbackLimits {
  perMinute: FixedWindow
  perDay: FixedWindow
  /** Avisos por correo por hora, para todo el worker: una ráfaga no inunda la casilla. */
  notices: FixedWindow
}

export function createFeedbackLimits(): FeedbackLimits {
  return {
    perMinute: new FixedWindow(5, 60_000),
    perDay: new FixedWindow(30, 86_400_000),
    notices: new FixedWindow(20, 3_600_000),
  }
}

export interface StoredFeedback extends FeedbackRecord {
  ticketId: string
  userId: string | null
  userAgent: string | null
  appVersion: string | null
  createdAt: Date
}

export interface FeedbackDeps {
  /** Guarda el mensaje. Tira `{ code: 11000 }` si el ticketId ya existe. */
  store: (doc: StoredFeedback) => Promise<void>
  /** Anota el resultado del correo en el mensaje guardado. */
  markEmailed: (ticketId: string, result: MailResult) => Promise<void>
  mailer: Mailer | null
  to: string
  siteUrl: string
  appVersion: string | null
  limits: FeedbackLimits
  now?: () => Date
  random?: (size: number) => Uint8Array
}

export interface FeedbackRequest {
  /** IP del borde o null en un pedido interno. Sólo es clave de un mapa en memoria. */
  clientKey: string | null
  userAgent: string | null
  userId: string | null
}

export type SubmitResult =
  | { status: 'ok', ticketId: string, emailed: boolean }
  | { status: 'dropped', ticketId: string }
  | { status: 'invalid', error: FeedbackError }
  | { status: 'rate_limited' }

function isDuplicateKey(err: unknown): boolean {
  return (err as { code?: number } | null)?.code === 11000
}

export async function submitSiteFeedback(
  input: FeedbackInput,
  request: FeedbackRequest,
  deps: FeedbackDeps,
): Promise<SubmitResult> {
  const now = deps.now ?? (() => new Date())
  const random = deps.random ?? ((size: number) => randomBytes(size))
  const newTicket = (kind: FeedbackKind) => makeTicketId(kind, random(5))

  if (looksAutomated(input)) {
    // A un programa le contestamos igual que a una persona: no aprende qué lo delató.
    return { status: 'dropped', ticketId: newTicket(input.kind === 'bug' ? 'bug' : 'suggestion') }
  }

  const at = now()
  const key = request.clientKey ?? 'local'
  if (!deps.limits.perMinute.hit(key, at.getTime()) || !deps.limits.perDay.hit(key, at.getTime())) {
    return { status: 'rate_limited' }
  }

  const result = sanitizeFeedback(input)
  if ('error' in result) return { status: 'invalid', error: result.error }
  const record = result.record

  const doc: StoredFeedback = {
    ...record,
    ticketId: newTicket(record.kind),
    userId: request.userId,
    // El navegador va sólo con los datos técnicos que la persona aceptó mandar.
    userAgent: record.tech ? (request.userAgent ?? '').slice(0, 300) || null : null,
    appVersion: deps.appVersion,
    createdAt: at,
  }
  try {
    await deps.store(doc)
  }
  catch (err) {
    if (!isDuplicateKey(err)) throw err
    // 32^5 = 33 millones de números: un choque es raro y un segundo choque seguido, más.
    doc.ticketId = newTicket(record.kind)
    await deps.store(doc)
  }

  let emailed = false
  if (deps.mailer && deps.to && deps.limits.notices.hit('owner', at.getTime())) {
    const mail = feedbackEmail(record, {
      ticketId: doc.ticketId,
      siteUrl: deps.siteUrl,
      at,
      appVersion: deps.appVersion,
      userAgent: doc.userAgent,
      signedIn: Boolean(request.userId),
    })
    let sent: MailResult
    try {
      sent = await deps.mailer.send({ to: deps.to, ...mail, ...(record.email ? { replyTo: record.email } : {}) })
    }
    catch (err) {
      sent = { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
    emailed = sent.ok
    try {
      await deps.markEmailed(doc.ticketId, sent)
    }
    catch (err) {
      console.error('[site-feedback] markEmailed failed', doc.ticketId, err)
    }
    if (!sent.ok) console.error('[site-feedback] email failed', doc.ticketId, sent.error ?? 'skipped')
  }

  return { status: 'ok', ticketId: doc.ticketId, emailed }
}

/**
 * Transporte de Resend por su API HTTP, con las mismas variables que src/services/mailer.ts
 * (RESEND_API_KEY, ALERTS_FROM_EMAIL). No usa el SDK: el SDK trae `@react-email/render` y Prettier
 * al bundle de Nitro, y acá alcanza con un POST. Sin clave devuelve null y el buzón sólo guarda.
 */
export function createFeedbackMailer(): Mailer | null {
  loadRepoEnvKeys(['RESEND_API_KEY', 'ALERTS_FROM_EMAIL', 'FEEDBACK_TO_EMAIL'])
  const apiKey = process.env.RESEND_API_KEY
  if (!apiKey) return null
  const from = process.env.ALERTS_FROM_EMAIL || 'onboarding@resend.dev'
  return {
    async send(msg) {
      try {
        const res = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: { 'authorization': `Bearer ${apiKey}`, 'content-type': 'application/json' },
          body: JSON.stringify({
            from,
            to: [msg.to],
            subject: msg.subject,
            html: msg.html,
            text: msg.text,
            ...(msg.replyTo ? { reply_to: msg.replyTo } : {}),
            ...(msg.headers ? { headers: msg.headers } : {}),
          }),
          signal: AbortSignal.timeout(8000),
        })
        const body = await res.json().catch(() => null) as { id?: string, message?: string } | null
        if (!res.ok) return { ok: false, error: `${res.status} ${body?.message ?? ''}`.trim() }
        return { ok: true, ...(body?.id ? { id: body.id } : {}) }
      }
      catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) }
      }
    },
  }
}

/** Adónde van los avisos. Se lee después de createFeedbackMailer(), que carga el `.env` de la raíz. */
export function feedbackDestination(): string {
  return process.env.FEEDBACK_TO_EMAIL || PUBLIC_CONTACT_EMAIL
}
