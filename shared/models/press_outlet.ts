import { Schema } from "mongoose";
import { mongoose } from "../connection/database";

/** Cómo anda el lector de cada medio. Sin esto, un feed caído parece un día sin noticias. */
export interface IPressOutlet {
  outletId: string;
  /** Desde cuándo se lee este medio. */
  since: Date;
  lastOkAt: Date | null;
  lastTriedAt: Date;
  lastError: string | null;
}

const PressOutletSchema = new Schema<IPressOutlet>(
  {
    outletId: { type: String, required: true },
    since: { type: Date, required: true },
    lastOkAt: { type: Date, default: null },
    lastTriedAt: { type: Date, required: true },
    lastError: { type: String, default: null },
  },
  { collection: "press_outlets" }
);

export const PressOutletModel =
  mongoose.models.PressOutlet || mongoose.model<IPressOutlet>("PressOutlet", PressOutletSchema);
