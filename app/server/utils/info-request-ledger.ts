import { uruguayClock } from '../../../shared/info-requests/deadline'
import { publicStatus, visibleFindings } from '../../../shared/info-requests/reply'
import { PUBLIC_STATUSES, REPLIED_STATUSES } from '../../../shared/info-requests/state'
import type { LedgerGroup, LedgerRequest, LedgerStatus, RequestLedger } from '../../../shared/info-requests/views'
import type { IInfoRequest } from '../../../shared/models/info_request'
import { type InfoRequestRow, publicInfoRequest, silenceIsProven } from './info-request-public'

/** Lo mínimo para contar, filtrar y ordenar. La página trae enteros sólo los pedidos que muestra. */
export const LEDGER_FIELDS = {
  'authorityKey': 1, 'authorityName': 1, 'status': 1, 'sentAt': 1, 'dueAt': 1, 'noteHeldAt': 1, 'purchases.compraId': 1,
  'mail.at': 1, 'mailDismissedAt': 1, 'mailGap': 1, 'mailCheckedAt': 1, 'replies.at': 1, 'replies.kind': 1, 'replies.visibleAt': 1, 'replies.heldAt': 1,
} as const

type StatusFields = Pick<IInfoRequest, 'status' | 'sentAt' | 'dueAt' | 'noteHeldAt' | 'mail' | 'mailDismissedAt' | 'mailGap' | 'mailCheckedAt' | 'replies'>
export type LedgerIndexRow = StatusFields & Pick<IInfoRequest, 'authorityKey' | 'authorityName'>
  & { _id?: unknown, purchases: { compraId: string }[] }

const GROUPS: Record<LedgerStatus, LedgerGroup> = {
  sent: 'waiting', expired: 'late', overdue: 'late', answered: 'replied', denied: 'replied', redirected: 'replied',
}

/** El estado público, o null si el pedido no salió. */
export function ledgerStatus(r: StatusFields, now: Date): LedgerStatus | null {
  if (!r.sentAt || !PUBLIC_STATUSES.includes(r.status)) return null
  // Con la nota retirada o un mensaje sin decidir, dice que pasó la fecha y no afirma que falte la respuesta.
  const status = r.status === 'overdue' && (r.noteHeldAt || !silenceIsProven(r, now)) ? 'sent' : publicStatus(r, now)
  return status === 'sent' && r.dueAt && r.dueAt < uruguayClock(now).day ? 'expired' : status as LedgerStatus
}

/** Los totales, los organismos y los `ids` de una página, del más nuevo al más viejo. */
export function ledgerIndex(
  rows: readonly LedgerIndexRow[],
  q: { group?: LedgerGroup | undefined, authority?: string | undefined, page: number, limit: number },
  now: Date,
): Omit<RequestLedger, 'requests'> & { ids: string[] } {
  const totals = { requests: 0, purchases: 0, waiting: 0, late: 0, replied: 0 }
  const authorities = new Map<string, RequestLedger['authorities'][number]>()
  const matches: LedgerIndexRow[] = []
  for (const r of rows) {
    const status = ledgerStatus(r, now)
    if (!status) continue
    const group = GROUPS[status]
    totals.requests++
    totals.purchases += r.purchases.length
    totals[group]++
    const authority = authorities.get(r.authorityKey) ?? { key: r.authorityKey, name: r.authorityName, requests: 0 }
    authority.requests++
    authorities.set(r.authorityKey, authority)
    if ((!q.group || q.group === group) && (!q.authority || q.authority === r.authorityKey)) matches.push(r)
  }
  matches.sort((a, b) => b.sentAt!.getTime() - a.sentAt!.getTime() || a.authorityName.localeCompare(b.authorityName, 'es'))
  const start = (q.page - 1) * q.limit
  return {
    ids: matches.slice(start, start + q.limit).map(r => String(r._id)),
    pagination: { page: q.page, limit: q.limit, total: matches.length, totalPages: Math.ceil(matches.length / q.limit) },
    totals,
    authorities: [...authorities.values()].sort((a, b) => a.name.localeCompare(b.name, 'es')),
  }
}

/** Un pedido del historial. Nombra cada campo: nada interno sale por descuido. */
export function ledgerRequest(r: InfoRequestRow, now: Date): LedgerRequest | null {
  const status = ledgerStatus(r, now)
  if (!status || !r.sentAt) return null
  const findings = visibleFindings(r, now)
  return {
    authorityName: r.authorityName,
    channel: r.channel,
    status,
    sentAt: r.sentAt,
    dueAt: r.dueAt ?? null,
    extended: !!r.extendedAt,
    repliedAt: REPLIED_STATUSES.includes(r.status) ? r.repliedAt ?? null : null,
    externalUrl: r.externalUrl ?? null,
    noteId: publicInfoRequest(r, undefined, now)?.noteId ?? null,
    purchases: r.purchases.map(p => ({
      compraId: p.compraId,
      releaseId: p.releaseId,
      organism: p.organism,
      items: p.items.map(item => item.description),
      causes: [...new Set(findings.filter(f => f.compraId === p.compraId).map(f => f.cause))],
    })),
  }
}
