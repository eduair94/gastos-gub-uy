import { Schema } from "mongoose";
import { mongoose } from "../connection/database";

/**
 * Un día de adjudicaciones del portal ya incorporado (`portal_days`).
 *
 * `src/jobs/sync-portal-releases.ts` escribe uno cuando guardó todas las compras integradas de ese
 * día. Un día sin documento está pendiente. Por eso un corte se retoma solo.
 */
export interface IPortalDay {
  /** `YYYY-MM-DD`, en la hora del portal. */
  _id: string;
  /** Todas las adjudicaciones que listó el portal ese día. */
  listed: number;
  /** Las que el feed mensual no publica. */
  integrated: number;
  /** Compras que el portal lista y cuya ficha no se pudo interpretar. */
  rejected: string[];
  syncedAt: Date;
}

const PortalDaySchema = new Schema<IPortalDay>(
  {
    _id: { type: String, required: true },
    listed: { type: Number, required: true },
    integrated: { type: Number, required: true },
    rejected: { type: [String], default: [] },
    syncedAt: { type: Date, required: true },
  },
  { collection: "portal_days" },
);

export const PortalDayModel = (mongoose.models.PortalDay
  || mongoose.model<IPortalDay>("PortalDay", PortalDaySchema)) as mongoose.Model<IPortalDay>;
