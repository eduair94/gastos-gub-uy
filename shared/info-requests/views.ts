/** Lo que la API le entrega a las páginas sobre un pedido. */
import type { RequestChannel } from "./authorities";
import type { OverdueNote } from "./note";
import type { ReplyCause } from "./reply";
import type { OwnerAction, RequestStatus } from "./state";

/** Qué dijo el organismo sobre el precio de un artículo. La cita es textual. */
export interface PublicFinding {
  item: string;
  cause: ReplyCause;
  quote: string;
  at: Date | string;
}

/** Lo que ve cualquiera en la ficha. `sentAt` cruza la API como texto. */
export interface PublicInfoRequest {
  authorityName: string;
  channel: RequestChannel;
  status: RequestStatus;
  sentAt: Date | string | null;
  dueAt: string | null;
  /** Pasó el último día del plazo. No dice que falte la respuesta. */
  expired: boolean;
  externalUrl: string | null;
  /** La nota pública, si el plazo venció sin respuesta. */
  noteId: string | null;
  findings: PublicFinding[];
}

/** La nota de un pedido vencido. Las fechas cruzan la API como texto. */
export interface PublicNote {
  id: string;
  path: string;
  authorityName: string;
  status: RequestStatus;
  sentAt: Date | string;
  dueAt: string;
  noteAt: Date | string;
  /** Sin respuesta, con el buzón leído hace poco y sin mensajes pendientes: se les puede contar a periodistas. */
  press: boolean;
  /** Una nota inventada, para mostrar el formato. */
  example?: true;
  note: OverdueNote;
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
