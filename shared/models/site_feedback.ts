import { Schema } from "mongoose";
import type { Model } from "mongoose";
import { mongoose } from "../connection/database";
import type { FeedbackKind, FeedbackTech } from "../feedback/site-feedback";

// Un mensaje del buzón del sitio: una sugerencia o un error del sitio (shared/feedback/site-feedback.ts).
// La ruta guarda el mensaje ANTES de mandar el aviso por correo. Si el correo falla, el mensaje queda acá
// con `emailed: false`.
//
// La IP no se guarda. El user agent se guarda sólo en un error con la casilla de datos técnicos marcada.
// Para cerrar un mensaje ya respondido: `status: "closed"` + `closedAt`.
export interface ISiteFeedback {
  ticketId: string;
  kind: FeedbackKind;
  message: string;
  email?: string | undefined;
  userId?: string | undefined;
  path: string;
  locale: "es" | "en";
  tech?: FeedbackTech | undefined;
  userAgent?: string | undefined;
  appVersion?: string | undefined;
  status: "open" | "closed";
  emailed: boolean;
  emailError?: string | undefined;
  closedAt?: Date | undefined;
  createdAt?: Date | undefined;
  updatedAt?: Date | undefined;
}

const SiteFeedbackSchema = new Schema<ISiteFeedback>(
  {
    ticketId: { type: String, required: true },
    kind: { type: String, required: true, enum: ["suggestion", "bug"] },
    message: { type: String, required: true },
    email: { type: String },
    userId: { type: String },
    path: { type: String, required: true },
    locale: { type: String, required: true, enum: ["es", "en"] },
    tech: {
      type: new Schema(
        {
          viewport: { type: String, default: null },
          screen: { type: String, default: null },
          language: { type: String, default: null },
          theme: { type: String, default: null },
        },
        { _id: false },
      ),
      default: undefined,
    },
    userAgent: { type: String },
    appVersion: { type: String },
    status: { type: String, required: true, enum: ["open", "closed"], default: "open" },
    emailed: { type: Boolean, required: true, default: false },
    emailError: { type: String },
    closedAt: { type: Date },
  },
  { timestamps: true, collection: "site_feedback" },
);

// Índices reales: scripts/ensure-indexes.ts (autoIndex está apagado).
SiteFeedbackSchema.index({ ticketId: 1 }, { unique: true });
SiteFeedbackSchema.index({ status: 1, createdAt: -1 });

export const SiteFeedbackModel: Model<ISiteFeedback> =
  (mongoose.models.SiteFeedback as Model<ISiteFeedback>)
  || mongoose.model<ISiteFeedback>("SiteFeedback", SiteFeedbackSchema);
