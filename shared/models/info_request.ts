import { Schema } from "mongoose";
import type { Model } from "mongoose";
import { mongoose } from "../connection/database";
import type { RequestChannel } from "../info-requests/authorities";
import type { RequestPurchase } from "../info-requests/select";
import { REPLY_CAUSES, REPLY_KINDS, type RequestReply } from "../info-requests/reply";
import { REQUEST_STATUSES, type RequestStatus, type SeenMail } from "../info-requests/state";

/**
 * Un pedido de la Ley 18.381 que hace el sitio, con la firma del dueño.
 *
 * TRAMPA: `body` se guarda SIN la identidad de quien firma. Nunca la agregues a este documento.
 */
export interface IInfoRequest {
  authorityKey: string;
  authorityName: string;
  channel: RequestChannel;
  address?: string | undefined;
  purchases: RequestPurchase[];
  title: string;
  body: string;
  status: RequestStatus;
  createdAt: Date;
  /** El dueño recibió el aviso. Sin esto, el pedido no sale. */
  notifiedAt?: Date | undefined;
  sendAfter?: Date | undefined;
  sendingAt?: Date | undefined;
  sentAt?: Date | undefined;
  /** Último día del plazo, "YYYY-MM-DD" en Uruguay. */
  dueAt?: string | undefined;
  extendedAt?: Date | undefined;
  /** Venció, y ninguna de sus compras alcanza para una nota pública. El job deja de reclamar. */
  expiredAt?: Date | undefined;
  overdueNoticeAt?: Date | undefined;
  /** Aviso al dueño sin entregar. El job lo repite hasta que llega. */
  noticeDue?: "sent" | "problem" | "published" | undefined;
  /** Por qué el job le preguntó al dueño en vez de publicar. Sin asunto ni texto del correo. */
  overdueReason?: string | undefined;
  /** La nota pública de un pedido sin respuesta. Ver src/jobs/info-requests/overdue.ts. */
  noteAfter?: Date | undefined;
  /** Lo que nombra la nota: las compras y precios que vio el dueño en el aviso. */
  notePurchases?: RequestPurchase[] | undefined;
  noteAt?: Date | undefined;
  /** El dueño frenó o retiró la nota. */
  noteHeldAt?: Date | undefined;
  /** Los mensajes que pueden ser una respuesta. Se guardan porque Gmail borra spam a los 30 días. */
  mail?: SeenMail[] | undefined;
  /** Última lectura completa del buzón. */
  mailCheckedAt?: Date | undefined;
  /** Fecha del último mensaje que el dueño ya conoce. */
  mailNotifiedAt?: Date | undefined;
  /** El dueño dijo que los mensajes hasta esta fecha no son una respuesta. */
  mailDismissedAt?: Date | undefined;
  /** El último problema del buzón que el dueño ya conoce, con la nota publicada. */
  mailWarned?: "unread" | "gap" | undefined;
  /** Hubo demasiados días sin leer el buzón: Gmail pudo borrar una respuesta. */
  mailGap?: boolean | undefined;
  repliedAt?: Date | undefined;
  /** Lo que contestó el organismo, leído por el job. Sin asunto, sin direcciones y sin datos personales. */
  replies?: RequestReply[] | undefined;
  /** Dónde se ve el pedido, si el canal lo publica. */
  externalUrl?: string | undefined;
  lastError?: string | undefined;
}

const ItemSchema = new Schema(
  { anomalyId: String, description: String, unitPrice: Number, currency: String },
  { _id: false },
);

const PurchaseSchema = new Schema(
  {
    compraId: { type: String, required: true },
    releaseId: { type: String, required: true },
    organism: { type: String },
    subject: { type: String },
    suppliers: { type: [String], default: [] },
    officialUrl: { type: String },
    excessUyu: { type: Number },
    items: { type: [ItemSchema], default: [] },
  },
  { _id: false },
);

const MailSchema = new Schema<SeenMail>(
  { from: { type: String }, at: { type: Date, required: true }, hidden: { type: Boolean } },
  { _id: false },
);

const ReplySchema = new Schema<RequestReply>(
  {
    at: { type: Date, required: true },
    from: { type: String },
    kind: { type: String, required: true, enum: REPLY_KINDS },
    attachments: { type: Number, default: 0 },
    unread: { type: Number, default: 0 },
    findings: {
      type: [new Schema({
        compraId: String, releaseId: String, anomalyId: String, item: String, quote: String,
        cause: { type: String, enum: REPLY_CAUSES },
      }, { _id: false })],
      default: [],
    },
    model: { type: String },
    notifiedAt: { type: Date },
    visibleAt: { type: Date },
    heldAt: { type: Date },
  },
  { _id: false },
);

const InfoRequestSchema = new Schema<IInfoRequest>(
  {
    authorityKey: { type: String, required: true },
    authorityName: { type: String, required: true },
    channel: { type: String, required: true, enum: ["email", "saip", "quesabes"] },
    address: { type: String },
    purchases: { type: [PurchaseSchema], default: [] },
    title: { type: String, required: true },
    body: { type: String, required: true },
    status: { type: String, required: true, enum: REQUEST_STATUSES },
    createdAt: { type: Date, required: true },
    notifiedAt: { type: Date },
    sendAfter: { type: Date },
    sendingAt: { type: Date },
    sentAt: { type: Date },
    dueAt: { type: String },
    extendedAt: { type: Date },
    expiredAt: { type: Date },
    overdueNoticeAt: { type: Date },
    noticeDue: { type: String, enum: ["sent", "problem", "published"] },
    overdueReason: { type: String },
    noteAfter: { type: Date },
    notePurchases: { type: [PurchaseSchema], default: undefined },
    noteAt: { type: Date },
    noteHeldAt: { type: Date },
    mail: { type: [MailSchema], default: undefined },
    mailCheckedAt: { type: Date },
    mailNotifiedAt: { type: Date },
    mailDismissedAt: { type: Date },
    mailWarned: { type: String, enum: ["unread", "gap"] },
    mailGap: { type: Boolean },
    repliedAt: { type: Date },
    replies: { type: [ReplySchema], default: undefined },
    externalUrl: { type: String },
    lastError: { type: String },
  },
  { collection: "info_requests" },
);

// Índices reales: scripts/ensure-indexes.ts (autoIndex está apagado). El único sobre la compra es lo
// que impide pedir dos veces el mismo caso.
InfoRequestSchema.index({ "purchases.compraId": 1 }, { unique: true });
InfoRequestSchema.index({ status: 1, sendAfter: 1 });
InfoRequestSchema.index({ authorityKey: 1, createdAt: -1 });

export const InfoRequestModel: Model<IInfoRequest>
  = (mongoose.models.InfoRequest as Model<IInfoRequest>)
    || mongoose.model<IInfoRequest>("InfoRequest", InfoRequestSchema);

/** Una clave con `undefined` borra el campo. */
export function patchUpdate(patch: Partial<IInfoRequest>) {
  const entries = Object.entries(patch);
  const set = entries.filter(([, value]) => value !== undefined);
  const unset = entries.filter(([, value]) => value === undefined).map(([key]) => [key, 1] as const);
  return {
    ...(set.length ? { $set: Object.fromEntries(set) } : {}),
    ...(unset.length ? { $unset: Object.fromEntries(unset) } : {}),
  };
}

/**
 * Escribe sólo si el pedido sigue en el estado `from`. Devuelve si escribió.
 *
 * El job y los enlaces del dueño escriben la misma fila: gana uno. `undefined` borra el campo.
 * Una prórroga conserva el estado y cambia el plazo: con `dueAt`, tampoco se pisa.
 */
export async function updateInfoRequest(id: string, from: RequestStatus, patch: Partial<IInfoRequest>, dueAt?: string): Promise<boolean> {
  const result = await InfoRequestModel.updateOne({ _id: id, status: from, ...(dueAt ? { dueAt } : {}) }, patchUpdate(patch));
  return result.matchedCount === 1;
}
