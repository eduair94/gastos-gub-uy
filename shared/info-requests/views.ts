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

/**
 * El estado de un pedido en el historial público.
 *
 * `expired` dice que pasó la fecha. `overdue` dice además que se revisó el buzón y no hay respuesta.
 */
export type LedgerStatus = "sent" | "expired" | "overdue" | "answered" | "denied" | "redirected";

/** Los filtros del historial. */
export const LEDGER_GROUPS = ["waiting", "late", "replied"] as const;
export type LedgerGroup = (typeof LEDGER_GROUPS)[number];

/** Una compra de un pedido. `causes` es lo que contestó el organismo; la cita está en la ficha. */
export interface LedgerPurchase {
  compraId: string;
  releaseId: string;
  organism: string;
  items: string[];
  causes: ReplyCause[];
}

/** Un pedido enviado, en el historial público. */
export interface LedgerRequest {
  authorityName: string;
  channel: RequestChannel;
  status: LedgerStatus;
  sentAt: Date | string;
  dueAt: string | null;
  /** El organismo pidió una prórroga: `dueAt` ya la incluye. */
  extended: boolean;
  /** Fecha de la respuesta, si contestó. */
  repliedAt: Date | string | null;
  externalUrl: string | null;
  noteId: string | null;
  purchases: LedgerPurchase[];
}

export interface RequestLedger {
  requests: LedgerRequest[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
  /** Sobre todos los pedidos enviados, sin los filtros. */
  totals: Record<LedgerGroup, number> & { requests: number; purchases: number };
  authorities: { key: string; name: string; requests: number }[];
}
