/**
 * El buzón del sitio: "Enviar una sugerencia" y "Reportar un error".
 *
 * Módulo PURO, sin Vue, Nuxt ni Mongo. Lo usan el formulario (app/components/FeedbackDialog.vue),
 * la ruta (app/server/api/site-feedback.post.ts) y la prueba (tests/unit/site-feedback.test.ts).
 * Las tres partes validan con las mismas listas cerradas y los mismos topes.
 *
 * "Reportar un error" es un error DEL SITIO: algo que no anda acá. Un dato mal cargado en una
 * compra lo corrige el organismo que lo cargó. Para eso está la guía /analytics/como-reportar y el
 * diálogo de errores de carga (ReportErrorDialog.vue). El formulario enlaza esa guía.
 */

export const FEEDBACK_KINDS = ['suggestion', 'bug'] as const
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number]

export const MESSAGE_MIN = 10
export const MESSAGE_MAX = 4000
export const EMAIL_MAX = 160
export const PATH_MAX = 300
/** Un envío más rápido que esto desde que se abrió el formulario es de un programa. */
export const MIN_FILL_MS = 2000

/** Prefijo del número de seguimiento: `SUG-7K2QD`, `BUG-M4X9A`. */
export const TICKET_PREFIX: Record<FeedbackKind, string> = { suggestion: 'SUG', bug: 'BUG' }

/** Enlaces directos: `/cualquier-pagina#sugerencia` abre el formulario con ese tipo. */
export const FEEDBACK_HASH: Record<FeedbackKind, string> = {
  suggestion: 'sugerencia',
  bug: 'reportar-error',
}

/** El tipo que pide un `#hash`, o null si el hash no es del buzón. */
export function kindFromHash(hash: string | null | undefined): FeedbackKind | null {
  const clean = String(hash ?? '').replace(/^#/, '').toLowerCase()
  return FEEDBACK_KINDS.find(kind => FEEDBACK_HASH[kind] === clean) ?? null
}

// Base32 de Crockford sin I, L, O ni U: el número se dicta y se copia sin confundir letras.
const TICKET_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const TICKET_RE = /^(SUG|BUG)-[0-9A-HJKMNP-TV-Z]{5}$/

/** Arma el número de seguimiento con 5 bytes al azar (uno por carácter). */
export function makeTicketId(kind: FeedbackKind, random: Uint8Array): string {
  if (random.length < 5) throw new Error('makeTicketId necesita 5 bytes')
  let body = ''
  for (let i = 0; i < 5; i++) body += TICKET_ALPHABET[random[i]! % 32]
  return `${TICKET_PREFIX[kind]}-${body}`
}

export function isTicketId(value: string): boolean {
  return TICKET_RE.test(value)
}

/** Lo que el navegador manda sólo cuando la persona deja marcada la casilla. */
export interface FeedbackTech {
  viewport: string | null
  screen: string | null
  language: string | null
  theme: 'light' | 'dark' | null
}

export interface FeedbackInput {
  kind?: unknown
  message?: unknown
  email?: unknown
  path?: unknown
  locale?: unknown
  includeTech?: unknown
  tech?: unknown
  /** Milisegundos desde que se abrió el formulario. */
  fillMs?: unknown
  /** Trampa: una persona nunca ve este campo. */
  website?: unknown
}

export interface FeedbackRecord {
  kind: FeedbackKind
  message: string
  email: string | null
  /** Ruta sin `?` ni `#`: esos llevan búsquedas, correos o números. */
  path: string
  locale: 'es' | 'en'
  /** Sólo en un error, y sólo con la casilla marcada. */
  tech: FeedbackTech | null
}

export type FeedbackError = 'kind' | 'message_short' | 'message_long' | 'email'

const EMAIL_RE = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[a-z]{2,}$/i
// Caracteres de control, salvo tabulación y salto de línea: rompen los clientes de correo.
// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u0008\v\f\u000E-\u001F\u007F]/g
const DIMENSIONS_RE = /^\d{2,5}x\d{2,5}$/
const LANGUAGE_RE = /^[a-z]{2,3}(?:-[a-z\d]{2,8}){0,2}$/i

function cleanText(value: unknown): string {
  if (typeof value !== 'string') return ''
  return value.replace(CONTROL_RE, '').replace(/\r\n?/g, '\n').trim()
}

function matchOrNull(value: unknown, re: RegExp, max: number): string | null {
  const text = cleanText(value).slice(0, max)
  return text && re.test(text) ? text : null
}

/**
 * Deja sólo la ruta: corta en el primer `?` o `#` y exige que empiece con una sola barra.
 * Cualquier otra cosa vuelve como `/`.
 */
export function cleanPath(value: unknown): string {
  const raw = cleanText(value).split(/[?#]/, 1)[0] ?? ''
  if (!raw.startsWith('/') || raw.startsWith('//')) return '/'
  if (/\s/.test(raw)) return '/'
  return raw.slice(0, PATH_MAX)
}

function sanitizeTech(value: unknown): FeedbackTech | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  return {
    viewport: matchOrNull(raw.viewport, DIMENSIONS_RE, 11),
    screen: matchOrNull(raw.screen, DIMENSIONS_RE, 11),
    language: matchOrNull(raw.language, LANGUAGE_RE, 20),
    theme: raw.theme === 'dark' || raw.theme === 'light' ? raw.theme : null,
  }
}

/** Valida un envío contra las listas cerradas. Devuelve el registro a guardar o el motivo del rechazo. */
export function sanitizeFeedback(
  input: FeedbackInput,
): { record: FeedbackRecord } | { error: FeedbackError } {
  const kind = FEEDBACK_KINDS.find(k => k === input.kind)
  if (!kind) return { error: 'kind' }

  const message = cleanText(input.message)
  if (message.length < MESSAGE_MIN) return { error: 'message_short' }
  if (message.length > MESSAGE_MAX) return { error: 'message_long' }

  let email: string | null = null
  if (typeof input.email === 'string' && input.email.trim()) {
    const value = input.email.trim()
    if (value.length > EMAIL_MAX || !EMAIL_RE.test(value)) return { error: 'email' }
    email = value.toLowerCase()
  }

  return {
    record: {
      kind,
      message,
      email,
      path: cleanPath(input.path),
      locale: input.locale === 'en' ? 'en' : 'es',
      tech: kind === 'bug' && input.includeTech === true ? sanitizeTech(input.tech) : null,
    },
  }
}

/** True cuando el envío viene de un programa: trampa completa o formulario llenado en menos de 2 s. */
export function looksAutomated(input: Pick<FeedbackInput, 'website' | 'fillMs'>): boolean {
  if (typeof input.website === 'string' && input.website.trim()) return true
  const fillMs = Number(input.fillMs)
  return !Number.isFinite(fillMs) || fillMs < MIN_FILL_MS
}

const KIND_LABEL: Record<FeedbackKind, string> = {
  suggestion: 'Sugerencia',
  bug: 'Error del sitio',
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export interface FeedbackMailContext {
  ticketId: string
  siteUrl: string
  at: Date
  appVersion?: string | null | undefined
  userAgent?: string | null | undefined
  signedIn?: boolean | undefined
}

/** El correo que recibe el equipo. El mensaje es texto de afuera: el HTML lo escapa todo. */
export function feedbackEmail(
  record: FeedbackRecord,
  ctx: FeedbackMailContext,
): { subject: string, text: string, html: string } {
  const label = KIND_LABEL[record.kind]
  const firstLine = (record.message.split('\n')[0] ?? '').slice(0, 60)
  const subject = `[${ctx.ticketId}] Con la tuya: ${firstLine}`.replace(/[\r\n]+/g, ' ')
  const pageUrl = `${ctx.siteUrl.replace(/\/$/, '')}${record.path}`

  const rows: Array<[string, string]> = [
    ['Número', ctx.ticketId],
    ['Tipo', label],
    ['Página', pageUrl],
    ['Idioma del sitio', record.locale],
    ['Correo para responder', record.email ?? 'no dejó correo'],
    ['Con sesión iniciada', ctx.signedIn ? 'sí' : 'no'],
    ['Fecha', ctx.at.toISOString()],
  ]
  if (record.tech) {
    rows.push(
      ['Versión del sitio', ctx.appVersion || '—'],
      ['Navegador', (ctx.userAgent || '—').slice(0, 300)],
      ['Ventana', record.tech.viewport ?? '—'],
      ['Pantalla', record.tech.screen ?? '—'],
      ['Idioma del navegador', record.tech.language ?? '—'],
      ['Tema', record.tech.theme ?? '—'],
    )
  }

  const replyLine = record.email
    ? 'Respondé este correo para contestarle: el Reply-To es su dirección.'
    : 'No dejó correo: no hay a quién responder.'
  const storeLine = `Guardado en la colección site_feedback con ticketId ${ctx.ticketId} (status open).`

  const text = [
    `${label} — ${ctx.ticketId}`,
    '',
    record.message,
    '',
    ...rows.map(([k, v]) => `${k}: ${v}`),
    '',
    replyLine,
    storeLine,
  ].join('\n')

  const html = [
    `<h2 style="margin:0 0 12px;font:600 18px/1.3 system-ui,sans-serif">${escapeHtml(label)} — ${escapeHtml(ctx.ticketId)}</h2>`,
    `<div style="white-space:pre-wrap;font:15px/1.5 system-ui,sans-serif;padding:12px;border-left:3px solid #37658f;background:#f4f6f7">${escapeHtml(record.message)}</div>`,
    '<table style="margin-top:16px;border-collapse:collapse;font:13px/1.4 system-ui,sans-serif">',
    ...rows.map(([k, v]) =>
      `<tr><td style="padding:3px 12px 3px 0;color:#536672">${escapeHtml(k)}</td><td style="padding:3px 0">${escapeHtml(v)}</td></tr>`),
    '</table>',
    `<p style="font:13px/1.4 system-ui,sans-serif;color:#536672">${escapeHtml(replyLine)}<br>${escapeHtml(storeLine)}</p>`,
  ].join('')

  return { subject, text, html }
}
