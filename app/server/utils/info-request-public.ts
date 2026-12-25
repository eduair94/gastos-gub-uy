import { PUBLIC_STATUSES } from '../../../shared/info-requests/state'
import type { PublicInfoRequest } from '../../../shared/info-requests/views'
import type { IInfoRequest } from '../../../shared/models/info_request'

/** Lo que la ficha muestra de un pedido del sitio. Nombra cada campo: nada interno sale por descuido. */
export function publicInfoRequest(r: IInfoRequest | null): PublicInfoRequest | null {
  if (!r || !PUBLIC_STATUSES.includes(r.status)) return null
  return {
    authorityName: r.authorityName,
    channel: r.channel,
    status: r.status,
    sentAt: r.sentAt ?? null,
    dueAt: r.dueAt ?? null,
    externalUrl: r.externalUrl ?? null,
  }
}
