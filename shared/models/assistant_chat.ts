import { Schema } from "mongoose";
import type { Model } from "mongoose";
import { mongoose } from "../connection/database";

/**
 * Una conversación con el asistente, de quien eligió guardarla en su cuenta.
 *
 * `body` es el registro entero como texto: lo arma y lo valida `app/utils/assistant/chats.ts`, igual que
 * en el navegador. Las demás columnas son las que lee la lista.
 */
export interface IAssistantChat {
  userId: string;
  chatId: string;
  title: string;
  /** Las fechas van en milisegundos, como las compara el navegador. */
  renamedAt: number;
  startedAt: number;
  activityAt: number;
  /** Sube con cada escritura. Una escritura sólo entra sobre la revisión que leyó. */
  rev: number;
  body: string;
  images: string[];
  /** Borrada: queda vacía para que otro aparato no la reviva. */
  deletedAt?: number | undefined;
  /** Mongo la borra solo a los 180 días sin uso. */
  expiresAt: Date;
}

const AssistantChatSchema = new Schema<IAssistantChat>(
  {
    userId: { type: String, required: true },
    chatId: { type: String, required: true },
    title: { type: String, default: "" },
    renamedAt: { type: Number, default: 0 },
    startedAt: { type: Number, required: true },
    activityAt: { type: Number, required: true },
    rev: { type: Number, required: true },
    body: { type: String, default: "" },
    images: { type: [String], default: [] },
    deletedAt: { type: Number },
    expiresAt: { type: Date, required: true },
  },
  { collection: "assistant_chats" }
);

AssistantChatSchema.index({ userId: 1, chatId: 1 }, { unique: true });
AssistantChatSchema.index({ userId: 1, activityAt: -1 });
AssistantChatSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const AssistantChatModel: Model<IAssistantChat> =
  (mongoose.models.AssistantChat as Model<IAssistantChat>)
  || mongoose.model<IAssistantChat>("AssistantChat", AssistantChatSchema);
