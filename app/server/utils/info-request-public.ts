import { buildOverdueNote } from '../../../shared/info-requests/note'
import { uruguayClock } from '../../../shared/info-requests/deadline'
import { publicStatus, visibleFindings } from '../../../shared/info-requests/reply'
import { pendingMail, PUBLIC_STATUSES } from '../../../shared/info-requests/state'
import type { PublicInfoRequest, PublicNote } from '../../../shared/info-requests/views'
import type { IInfoRequest } from '../../../shared/models/info_request'

/** La fila de Mongo. `_id` falta en las vistas que no enlazan la nota. */
export type InfoRequestRow = IInfoRequest & { _id?: unknown }

/** Una nota existe desde que se publica y mientras el dueño no la retire. */
const NOTE_STATUSES = ['overdue', 'answered', 'denied', 'redirected']
function hasNote(r: InfoRequestRow): boolean {
  return !!r._id && !!r.noteAt && !r.noteHeldAt && !!r.notePurchases?.length && NOTE_STATUSES.includes(r.status)
}

/**
 * Lo que la ficha muestra de un pedido del sitio. Nombra cada campo: nada interno sale por descuido.
 * `compraId` deja sólo las citas de esa compra: un pedido lleva hasta veinte.
 */
export function publicInfoRequest(r: InfoRequestRow | null, compraId?: string, now: Date = new Date()): PublicInfoRequest | null {
  if (!r || !PUBLIC_STATUSES.includes(r.status)) return null
  // Con la nota retirada, el sitio tampoco afirma que venció sin respuesta.
  if (r.status === 'overdue' && r.noteHeldAt) return null
  return {
    authorityName: r.authorityName,
    channel: r.channel,
    status: publicStatus(r, now),
    sentAt: r.sentAt ?? null,
    dueAt: r.dueAt ?? null,
    expired: !!r.dueAt && r.dueAt < uruguayClock(now).day,
    externalUrl: r.externalUrl ?? null,
    noteId: hasNote(r) ? String(r._id) : null,
    findings: visibleFindings(r, now)
      .filter(f => f.compraId === compraId)
      .map(({ item, cause, quote, at }) => ({ item, cause, quote, at })),
  }
}

/** Una nota inventada. Muestra el formato y le da al deploy una página de este tipo para probar. */
export function exampleNote(): PublicNote {
  const purchases = [{
    compraId: '0000000',
    releaseId: 'ejemplo',
    organism: 'Unidad de ejemplo',
    suppliers: [],
    officialUrl: 'https://www.comprasestatales.gub.uy/',
    excessUyu: 100_000,
    items: [{ anomalyId: 'ejemplo', description: 'Artículo de ejemplo', unitPrice: 1000, currency: 'UYU' }],
  }]
  const example = publicNote({
    _id: 'ejemplo',
    authorityKey: 'ejemplo',
    authorityName: 'Organismo de ejemplo',
    channel: 'email',
    title: '',
    body: '',
    status: 'overdue',
    createdAt: new Date('2026-01-05T12:00:00Z'),
    sentAt: new Date('2026-01-07T12:00:00Z'),
    dueAt: '2026-02-04',
    noteAt: new Date('2026-02-06T12:00:00Z'),
    purchases,
    notePurchases: purchases,
  })!
  return { ...example, example: true, press: false }
}

/** El buzón se lee una vez por día. Pasado este rato, no consta que siga sin respuesta. */
const MAIL_FRESH_MS = 48 * 3_600_000

/** El buzón se leyó hace poco y no tiene un mensaje sin decidir. Sólo entonces consta la falta de respuesta. */
export function silenceIsProven(r: Pick<IInfoRequest, 'mail' | 'mailDismissedAt' | 'mailGap' | 'mailCheckedAt' | 'replies'>, now: Date): boolean {
  return !pendingMail(r).length && !r.mailGap && !!r.mailCheckedAt && now.getTime() - r.mailCheckedAt.getTime() < MAIL_FRESH_MS
}

/** La nota pública de un pedido vencido, o null si no se publicó. */
export function publicNote(r: InfoRequestRow | null, now: Date = new Date()): PublicNote | null {
  if (!r || !hasNote(r) || !r.sentAt || !r.dueAt || !r.noteAt || !r.notePurchases) return null
  return {
    id: String(r._id),
    path: `/investigaciones/sin-respuesta/${String(r._id)}`,
    authorityName: r.authorityName,
    status: publicStatus(r, now),
    sentAt: r.sentAt,
    dueAt: r.dueAt,
    noteAt: r.noteAt,
    press: r.status === 'overdue' && silenceIsProven(r, now),
    note: buildOverdueNote({
      authorityName: r.authorityName,
      purchases: r.notePurchases,
      sentAt: r.sentAt,
      dueAt: r.dueAt,
      noteAt: r.noteAt,
      status: publicStatus(r, now),
      extended: !!r.extendedAt,
      repliedAt: r.repliedAt,
    }),
  }
}
