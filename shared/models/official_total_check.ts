import { Schema } from "mongoose";
import { mongoose } from "../connection/database";

/**
 * Una comparación entre el total del feed y el «Monto Total de la Compra» de la ficha oficial.
 *
 * La escribe `src/jobs/correct-lumpsum-artifacts.ts`. Existe para que el job sea incremental: una
 * ficha ya leída no se vuelve a pedir mientras el feed no cambie el total.
 */
export interface IOfficialTotalCheck {
  /** El `id` del release, p. ej. `adjudicacion-49180`. */
  _id: string;
  storedTotal: number;
  storedCurrency: string;
  officialTotal?: number | undefined;
  officialCurrency?: string | undefined;
  /** Falso cuando la ficha no dio un total comparable. */
  verified: boolean;
  /** Cuántas resoluciones firmadas se leyeron. Una publicada después se lee también. */
  resolutionsRead?: number | undefined;
  /** La última vez que el portal no entregó una resolución. */
  resolutionFailedAt?: Date | undefined;
  checkedAt: Date;
}

const OfficialTotalCheckSchema = new Schema<IOfficialTotalCheck>(
  {
    _id: { type: String, required: true },
    storedTotal: { type: Number, required: true },
    storedCurrency: { type: String, required: true },
    officialTotal: { type: Number },
    officialCurrency: { type: String },
    verified: { type: Boolean, required: true },
    resolutionsRead: { type: Number },
    resolutionFailedAt: { type: Date },
    checkedAt: { type: Date, required: true },
  },
  { collection: "official_total_checks" },
);

export const OfficialTotalCheckModel = (mongoose.models.OfficialTotalCheck
  || mongoose.model<IOfficialTotalCheck>("OfficialTotalCheck", OfficialTotalCheckSchema)) as mongoose.Model<IOfficialTotalCheck>;
