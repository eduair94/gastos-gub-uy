import { Schema } from "mongoose";
import { mongoose } from "../connection/database";

/**
 * Un día de adjudicaciones del portal que ya se leyó (`portal_days`).
 *
 * `src/jobs/sync-portal-releases.ts` escribe uno por día leído. Con `open: true` el día sigue
 * pendiente, igual que uno sin documento. Por eso un corte se retoma solo.
 */
export interface IPortalDay {
  /** `YYYY-MM-DD`, en la hora del portal. */
  _id: string;
  /** Todas las adjudicaciones que listó el portal ese día. */
  listed: number;
  /** Las que el feed mensual no publica. */
  integrated: number;
  /** Faltan compras de este día. No cuenta como incorporado. */
  open?: boolean;
  /** Cuántas noches se leyó. */
  attempts: number;
  /** Compras que el portal lista y cuya ficha no se pudo leer. */
  rejected: string[];
  syncedAt: Date;
}

const PortalDaySchema = new Schema<IPortalDay>(
  {
    _id: { type: String, required: true },
    listed: { type: Number, required: true },
    integrated: { type: Number, required: true },
    open: { type: Boolean },
    attempts: { type: Number, required: true },
    rejected: { type: [String], default: [] },
    syncedAt: { type: Date, required: true },
  },
  { collection: "portal_days" },
);

export const PortalDayModel = (mongoose.models.PortalDay
  || mongoose.model<IPortalDay>("PortalDay", PortalDaySchema)) as mongoose.Model<IPortalDay>;
