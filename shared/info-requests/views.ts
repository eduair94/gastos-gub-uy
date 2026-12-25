/** Lo que la API le entrega a las páginas sobre un pedido. */
import type { RequestChannel } from "./authorities";
import type { OwnerAction, RequestStatus } from "./state";

/** Lo que ve cualquiera en la ficha. `sentAt` cruza la API como texto. */
export interface PublicInfoRequest {
  authorityName: string;
  channel: RequestChannel;
  status: RequestStatus;
  sentAt: Date | string | null;
  dueAt: string | null;
  externalUrl: string | null;
}

/** Lo que ve el dueño antes de confirmar la acción de un aviso. */
export interface OwnerActionView {
  action: OwnerAction;
  authorityName: string;
  purchases: { compraId: string; organism: string }[];
  status: RequestStatus;
  /** La acción ya estaba aplicada. */
  done: boolean;
  allowed: boolean;
}

/** `status` es null cuando el enlace no es válido. */
export interface OwnerActionResult {
  ok: boolean;
  status: RequestStatus | null;
}
