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

export const OWNER_ACTIONS = ["cancel", "answered", "denied", "redirected", "extended", "bounced", "delivered", "overdue", "hold", "holdReply", "receipt"] as const;
export type OwnerAction = (typeof OWNER_ACTIONS)[number];

/** Lo único que ve el público. El resto son pasos internos. */
export const PUBLIC_STATUSES: readonly RequestStatus[] = ["sent", "answered", "denied", "redirected", "overdue"];

/** El organismo contestó sobre el pedido. */
export const REPLIED_STATUSES: readonly RequestStatus[] = ["answered", "denied", "redirected"];

const REPLIES = { answered: "answered", denied: "denied", redirected: "redirected" } as const;

/** Un mensaje que puede ser una respuesta. Nunca guarda la dirección, el asunto ni el texto. */
export interface SeenMail {
  /** Sólo el dominio. */
  from: string;
  at: Date;
  /** Está en spam o papelera. */
  hidden: boolean;
}

export interface MailState {
  mail?: SeenMail[] | undefined;
  mailDismissedAt?: Date | undefined;
  replies?: { at: Date; kind: string; model?: string | undefined }[] | undefined;
}

function unsettled(r: MailState, settled: (reply: { kind: string; model?: string | undefined }) => boolean): SeenMail[] {
  const read = new Set((r.replies ?? []).filter(settled).map(x => x.at.getTime()));
  return (r.mail ?? []).filter(m => !read.has(m.at.getTime()) && (!r.mailDismissedAt || m.at > r.mailDismissedAt)).sort((a, b) => a.at.getTime() - b.at.getTime());
}

/** Los mensajes que ni el dueño ni el job dijeron qué son, del más viejo al más nuevo. */
export const pendingMail = (r: MailState): SeenMail[] => unsettled(r, x => x.kind !== "sin-leer");

/**
 * Los que frenan una nota. Suma los acuses que clasificó la IA: una respuesta tomada por un acuse
 * termina en una nota que acusa al organismo de no contestar.
 */
export const blockingMail = (r: MailState): SeenMail[] => unsettled(r, x => x.kind !== "sin-leer" && !(x.kind === "acuse" && x.model));

const TRANSITIONS: Readonly<Partial<Record<RequestStatus, Partial<Record<OwnerAction, RequestStatus>>>>> = {
  scheduled: { cancel: "cancelled" },
  needs_owner: { cancel: "cancelled", delivered: "sent" },
  uncertain: { ...REPLIES, delivered: "sent", bounced: "failed" },
  sent: { ...REPLIES, extended: "sent", bounced: "failed", overdue: "overdue", hold: "sent", receipt: "sent" },
  overdue: { ...REPLIES, extended: "sent", bounced: "failed", overdue: "overdue", hold: "overdue", receipt: "overdue" },
  // Una respuesta mal marcada se corrige con otro enlace. «Sólo es un acuse» devuelve el plazo.
  answered: { ...REPLIES, extended: "sent", receipt: "sent", hold: "answered", holdReply: "answered" },
  denied: { ...REPLIES, extended: "sent", receipt: "sent", hold: "denied", holdReply: "denied" },
  redirected: { ...REPLIES, extended: "sent", receipt: "sent", hold: "redirected", holdReply: "redirected" },
};

export function nextStatus(from: RequestStatus, action: OwnerAction): RequestStatus | null {
  return TRANSITIONS[from]?.[action] ?? null;
}
