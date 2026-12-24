import { Schema } from "mongoose";
import { mongoose } from "../connection/database";

/**
 * Una reparación de datos que ya terminó. El job que la hace consulta acá antes de recorrer
 * `releases`: una vez completa, la corrida siguiente termina sin leer nada.
 */
export interface IDataRepair {
  /** El nombre de la reparación, p. ej. `missing-currency-usd`. */
  _id: string;
  repaired: number;
  completedAt: Date;
}

const DataRepairSchema = new Schema<IDataRepair>(
  {
    _id: { type: String, required: true },
    repaired: { type: Number, required: true },
    completedAt: { type: Date, required: true },
  },
  { collection: "data_repairs" },
);

export const DataRepairModel = (mongoose.models.DataRepair
  || mongoose.model<IDataRepair>("DataRepair", DataRepairSchema)) as mongoose.Model<IDataRepair>;
