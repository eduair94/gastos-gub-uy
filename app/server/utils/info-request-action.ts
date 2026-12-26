import { verifyLinkToken } from '../../../shared/alerts/link-token'
import { addBusinessDays, REQUEST_DAYS, uruguayClock } from '../../../shared/info-requests/deadline'
import { nextStatus, OWNER_ACTIONS, type OwnerAction, pendingMail, type RequestStatus } from '../../../shared/info-requests/state'
import type { OwnerActionResult, OwnerActionView } from '../../../shared/info-requests/views'
import { type IInfoRequest, InfoRequestModel, updateInfoRequest } from '../../../shared/models/info_request'

/**
 * Los enlaces de los avisos al dueño. El token firma `<id del pedido>:<acción>`.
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

/** El estado que deja cada acción. La prórroga y el freno de la nota se reconocen por su fecha. */
const RESULT: Record<Exclude<OwnerAction, 'extended' | 'hold'>, RequestStatus> = {
  cancel: 'cancelled',
  answered: 'answered',
  denied: 'denied',
  redirected: 'redirected',
  bounced: 'failed',
  delivered: 'sent',
  overdue: 'overdue',
}

function readToken(token: string, secret: string, now: Date): { id: string, action: OwnerAction } | null {
  if (!secret) return null
  const [id, action] = verifyLinkToken(token, secret, now)?.split(':') ?? []
  const known = OWNER_ACTIONS.find(a => a === action)
  return id && known ? { id, action: known } : null
}

/** La firma sirve, exista o no el pedido. El job lo consulta antes de avisar y de enviar. */
export function isSignedLink(token: string, secret: string, now: Date = new Date()): boolean {
  return readToken(token, secret, now) !== null
}

function isDone(r: IInfoRequest, action: OwnerAction): boolean {
  if (action === 'extended') return !!r.extendedAt
  if (action === 'hold') return !!r.noteHeldAt
  // Confirmar otra vez el vencido devuelve una nota retirada, o descarta un mensaje que no era respuesta.
  if (action === 'overdue' && (r.noteHeldAt || pendingMail(r))) return false
  return r.status === RESULT[action]
}

function target(r: IInfoRequest, action: OwnerAction, now: Date): RequestStatus | null {
  if ((action === 'overdue' || action === 'hold') && !(r.dueAt && r.dueAt < uruguayClock(now).day)) return null
  // Sin compras que nombrar no hay nota.
  if (action === 'overdue' && !r.notePurchases?.length) return null
  return nextStatus(r.status, action)
}

/** Una prórroga abre otro plazo: la nota anterior deja de valer. */
const NO_NOTE = { noteAfter: undefined, notePurchases: undefined, noteAt: undefined, noteHeldAt: undefined, mailGap: undefined } satisfies Partial<IInfoRequest>

function changes(r: IInfoRequest, action: OwnerAction, now: Date): Partial<IInfoRequest> {
  if (action === 'extended') {
    const from = r.dueAt ?? uruguayClock(now).day
    return { dueAt: addBusinessDays(from, REQUEST_DAYS), extendedAt: now, overdueNoticeAt: undefined, overdueReason: undefined, mailDismissedAt: r.mailNotifiedAt, ...NO_NOTE }
  }
  if (action === 'delivered') {
    const sentAt = r.sendingAt ?? now
    return { sentAt, dueAt: addBusinessDays(uruguayClock(sentAt).day, REQUEST_DAYS), lastError: undefined }
  }
  // Descarta sólo el mensaje que el dueño conoce. Uno posterior vuelve a avisar.
  if (action === 'overdue') return { noteAt: r.noteAt ?? now, noteHeldAt: undefined, mailDismissedAt: r.mailNotifiedAt }
  if (action === 'hold') return { noteHeldAt: now }
  if (action === 'answered' || action === 'denied' || action === 'redirected') return { repliedAt: r.repliedAt ?? now }
  return action === 'bounced' ? { lastError: 'el dueño marcó que el correo no llegó' } : {}
}

export async function applyOwnerAction(store: ActionStore, token: string, secret: string, now: Date = new Date()): Promise<OwnerActionResult> {
  const link = readToken(token, secret, now)
  const request = link && await store.find(link.id)
  if (!link || !request) return { ok: false, status: null }
  if (isDone(request, link.action)) return { ok: true, status: request.status }

  const status = target(request, link.action, now)
  if (!status) return { ok: false, status: request.status }
  if (await store.update(link.id, request.status, { ...changes(request, link.action, now), noticeDue: undefined, status })) return { ok: true, status }

  // Otro escribió en el medio: el job tomó el pedido, o el dueño hizo clic dos veces.
  const current = await store.find(link.id)
  // El job publicó la nota mientras el dueño la frenaba: la retira.
  if (link.action === 'hold' && current && current.status !== request.status) return applyOwnerAction(store, token, secret, now)
  return { ok: !!current && isDone(current, link.action), status: current?.status ?? null }
}

/** Lo que la página muestra antes de confirmar. No escribe. */
export async function describeOwnerAction(store: ActionStore, token: string, secret: string, now: Date = new Date()): Promise<OwnerActionView | null> {
  const link = readToken(token, secret, now)
  const request = link && await store.find(link.id)
  if (!link || !request) return null
  const done = isDone(request, link.action)
  return {
    action: link.action,
    authorityName: request.authorityName,
    purchases: request.purchases.map(p => ({ compraId: p.compraId, organism: p.organism })),
    status: request.status,
    done,
    allowed: !done && target(request, link.action, now) !== null,
  }
}
