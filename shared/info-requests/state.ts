/** Los estados de un pedido y lo que el dueño puede hacer desde cada uno. */
export type RequestStatus =
  | "scheduled" // avisado al dueño, espera 24 horas
  | "sending" // tomado por un proceso
  | "sent" // enviado, corre el plazo
  | "needs_owner" // falta una acción del dueño
  | "answered"
  | "denied"
  | "redirected"
  | "overdue" // venció sin respuesta
  | "cancelled"
  | "failed" // rechazado o rebotado
  | "uncertain"; // no se sabe si salió

export const REQUEST_STATUSES: readonly RequestStatus[] = [
  "scheduled", "sending", "sent", "needs_owner", "answered", "denied", "redirected", "overdue", "cancelled", "failed", "uncertain",
];

export const OWNER_ACTIONS = ["cancel", "answered", "denied", "redirected", "extended", "bounced", "delivered", "overdue", "hold"] as const;
export type OwnerAction = (typeof OWNER_ACTIONS)[number];

/** Lo único que ve el público. El resto son pasos internos. */
export const PUBLIC_STATUSES: readonly RequestStatus[] = ["sent", "answered", "denied", "redirected", "overdue"];

/** El organismo contestó sobre el pedido. */
export const REPLIED_STATUSES: readonly RequestStatus[] = ["answered", "denied", "redirected"];

const REPLIES = { answered: "answered", denied: "denied", redirected: "redirected" } as const;

/** Hay un mensaje y el dueño todavía no dijo qué es. */
export function pendingMail(r: { mailAt?: Date | undefined; mailDismissedAt?: Date | undefined }): boolean {
  return !!r.mailAt && (!r.mailDismissedAt || r.mailAt > r.mailDismissedAt);
}

const TRANSITIONS: Readonly<Partial<Record<RequestStatus, Partial<Record<OwnerAction, RequestStatus>>>>> = {
  scheduled: { cancel: "cancelled" },
  needs_owner: { cancel: "cancelled", delivered: "sent" },
  uncertain: { ...REPLIES, delivered: "sent", bounced: "failed" },
  sent: { ...REPLIES, extended: "sent", bounced: "failed", overdue: "overdue", hold: "sent" },
  overdue: { ...REPLIES, extended: "sent", bounced: "failed", overdue: "overdue", hold: "overdue" },
  // Una respuesta mal marcada se corrige con otro de los tres enlaces.
  answered: { ...REPLIES, hold: "answered" },
  denied: { ...REPLIES, hold: "denied" },
  redirected: { ...REPLIES, hold: "redirected" },
};

export function nextStatus(from: RequestStatus, action: OwnerAction): RequestStatus | null {
  return TRANSITIONS[from]?.[action] ?? null;
}
