import { verifyLinkToken } from '../../../shared/alerts/link-token'
import { addBusinessDays, REQUEST_DAYS, uruguayClock } from '../../../shared/info-requests/deadline'
import { extensionPatch, type RequestReply } from '../../../shared/info-requests/reply'
import { type OwnerLink, parseOwnerLink } from '../../../shared/info-requests/owner-link'
import { blockingMail, nextStatus, type OwnerAction, REPLIED_STATUSES, type RequestStatus } from '../../../shared/info-requests/state'
import type { OwnerActionResult, OwnerActionView } from '../../../shared/info-requests/views'
import { type IInfoRequest, InfoRequestModel, updateInfoRequest } from '../../../shared/models/info_request'

/**
 * Los enlaces de los avisos al dueño. Lo que firma el token está en `owner-link.ts`.
 *
 * El job puede enviar en el mismo segundo en que el dueño cancela. Cada escritura exige el estado
 * que se leyó: gana uno solo y la página dice cuál.
 */
export interface ActionStore {
  find: (id: string) => Promise<IInfoRequest | null>
  update: (id: string, from: RequestStatus, patch: Partial<IInfoRequest>) => Promise<boolean>
}

export const infoRequestActionStore: ActionStore = {
  find: id => InfoRequestModel.findById(id).lean<IInfoRequest>().exec(),
  update: updateInfoRequest,
}

/** El estado que deja cada acción. La prórroga y los frenos se reconocen por su fecha. */
const RESULT: Record<Exclude<OwnerAction, 'extended' | 'hold' | 'holdReply' | 'receipt'>, RequestStatus> = {
  cancel: 'cancelled',
  answered: 'answered',
  denied: 'denied',
  redirected: 'redirected',
  bounced: 'failed',
  delivered: 'sent',
  overdue: 'overdue',
}

function readToken(token: string, secret: string, now: Date): OwnerLink | null {
  const payload = secret && verifyLinkToken(token, secret, now)
  return payload ? parseOwnerLink(payload) : null
}

/** La firma sirve, exista o no el pedido. El job lo consulta antes de avisar y de enviar. */
export function isSignedLink(token: string, secret: string, now: Date = new Date()): boolean {
  return readToken(token, secret, now) !== null
}

/** La respuesta que nombraba el aviso. */
const replyOf = (r: IInfoRequest, seen: Date | undefined): RequestReply | undefined => r.replies?.find(x => x.at.getTime() === seen?.getTime())

/** Hasta dónde quedan descartados los mensajes. Un enlace viejo no retrocede la fecha. */
function dismissedAt(r: IInfoRequest, seen: Date | undefined): Date | undefined {
  return seen && (!r.mailDismissedAt || seen > r.mailDismissedAt) ? seen : r.mailDismissedAt
}

function isDone(r: IInfoRequest, { action, seen }: OwnerLink): boolean {
  if (action === 'extended') return !!r.extendedAt && !REPLIED_STATUSES.includes(r.status)
  if (action === 'receipt') return !REPLIED_STATUSES.includes(r.status) && dismissedAt(r, seen) === r.mailDismissedAt
  if (action === 'hold') return !!r.noteHeldAt
  if (action === 'holdReply') return !!replyOf(r, seen)?.heldAt
  // Confirmar otra vez el vencido devuelve una nota retirada, o descarta un mensaje que no era respuesta.
  if (action === 'overdue' && (r.noteHeldAt || r.mailGap || dismissedAt(r, seen) !== r.mailDismissedAt)) return false
  return r.status === RESULT[action]
}

function target(r: IInfoRequest, { action, seen }: OwnerLink, now: Date): RequestStatus | null {
  if ((action === 'overdue' || action === 'hold') && !(r.dueAt && r.dueAt < uruguayClock(now).day)) return null
  if (action === 'holdReply' && !replyOf(r, seen)) return null
  // Sin compras que nombrar no hay nota.
  if (action === 'overdue' && !r.notePurchases?.length) return null
  // Después de este aviso llegó otro mensaje: el dueño decide con el aviso nuevo.
  if (action === 'overdue' && r.status === 'sent' && blockingMail({ mail: r.mail, mailDismissedAt: dismissedAt(r, seen), replies: r.replies }).length) return null
  // La nota ya publicada vuelve a valer.
  if (action === 'receipt' && REPLIED_STATUSES.includes(r.status) && r.noteAt && !r.noteHeldAt) return 'overdue'
  return nextStatus(r.status, action)
}

/** Lo que el job leyó en ese mensaje estaba mal: sus citas no se publican. */
function undone(r: IInfoRequest, seen: Date | undefined, now: Date): Partial<IInfoRequest> {
  const wrong = replyOf(r, seen)
  return { repliedAt: undefined, ...(wrong ? { replies: r.replies!.map(x => (x === wrong ? { ...x, heldAt: now } : x)) } : {}) }
}

function changes(r: IInfoRequest, { action, seen }: OwnerLink, now: Date): Partial<IInfoRequest> {
  if (action === 'extended') {
    return { ...(r.extendedAt ? {} : extensionPatch(r.dueAt, now)), ...undone(r, seen, now), mailDismissedAt: dismissedAt(r, seen) }
  }
  if (action === 'receipt') return { ...undone(r, seen, now), mailDismissedAt: dismissedAt(r, seen) }
  if (action === 'delivered') {
    const sentAt = r.sendingAt ?? now
    return { sentAt, dueAt: addBusinessDays(uruguayClock(sentAt).day, REQUEST_DAYS), lastError: undefined }
  }
  if (action === 'overdue') return { noteAt: r.noteAt ?? now, noteHeldAt: undefined, mailDismissedAt: dismissedAt(r, seen), mailGap: undefined, mailWarned: undefined }
  if (action === 'hold') return { noteHeldAt: now }
  if (action === 'holdReply') return { replies: r.replies?.map(x => (x === replyOf(r, seen) ? { ...x, heldAt: now } : x)) }
  if (action === 'answered' || action === 'denied' || action === 'redirected') return { repliedAt: r.repliedAt ?? now }
  return action === 'bounced' ? { lastError: 'el dueño marcó que el correo no llegó' } : {}
}

export async function applyOwnerAction(store: ActionStore, token: string, secret: string, now: Date = new Date()): Promise<OwnerActionResult> {
  const link = readToken(token, secret, now)
  const request = link && await store.find(link.id)
  if (!link || !request) return { ok: false, status: null }
  if (isDone(request, link)) return { ok: true, status: request.status }

  const status = target(request, link, now)
  if (!status) return { ok: false, status: request.status }
  if (await store.update(link.id, request.status, { ...changes(request, link, now), noticeDue: undefined, status })) return { ok: true, status }

  // Otro escribió en el medio: el job tomó el pedido, o el dueño hizo clic dos veces.
  const current = await store.find(link.id)
  // El job publicó la nota mientras el dueño la frenaba: la retira.
  if (link.action === 'hold' && current && current.status !== request.status) return applyOwnerAction(store, token, secret, now)
  return { ok: !!current && isDone(current, link), status: current?.status ?? null }
}

/** Lo que la página muestra antes de confirmar. No escribe. */
export async function describeOwnerAction(store: ActionStore, token: string, secret: string, now: Date = new Date()): Promise<OwnerActionView | null> {
  const link = readToken(token, secret, now)
  const request = link && await store.find(link.id)
  if (!link || !request) return null
  const done = isDone(request, link)
  return {
    action: link.action,
    authorityName: request.authorityName,
    purchases: request.purchases.map(p => ({ compraId: p.compraId, organism: p.organism })),
    status: request.status,
    done,
    allowed: !done && target(request, link, now) !== null,
  }
}
