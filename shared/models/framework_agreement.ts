import { Schema } from "mongoose";
import type { Model } from "mongoose";
import { mongoose } from "../connection/database";

/**
 * Un convenio marco adjudicado, con su fecha de vigencia. Lo escribe
 * `src/jobs/refresh-framework-agreements.ts` desde Compras Estatales.
 */
export interface IFrameworkAgreement {
  compraId: string;
  /** «2/2024». */
  number: string;
  /** «UACM - ARCE». */
  buyer: string;
  object: string;
  /** El último día de vigencia, a medianoche UTC. */
  validUntil: Date;
  resolvedAt?: Date | undefined;
  /** Las prórrogas publicadas, de la más nueva a la más vieja. */
  extensions: { publishedAt: Date; url: string }[];
  /** Los proveedores que ofertaron. La ficha no resume cuántos ganaron. */
  participants: number;
  /** El convenio en la Tienda Virtual. */
  storeUrl?: string | undefined;
  checkedAt: Date;
}

const FrameworkAgreementSchema = new Schema<IFrameworkAgreement>(
  {
    compraId: { type: String, required: true },
    number: { type: String, required: true },
    buyer: { type: String, required: true },
    object: { type: String, required: true },
    validUntil: { type: Date, required: true },
    resolvedAt: { type: Date },
    extensions: { type: [new Schema({ publishedAt: Date, url: String }, { _id: false })], default: [] },
    participants: { type: Number, default: 0 },
    storeUrl: { type: String },
    checkedAt: { type: Date, required: true },
  },
  { collection: "framework_agreements" }
);

export const FrameworkAgreementModel: Model<IFrameworkAgreement> =
  (mongoose.models.FrameworkAgreement as Model<IFrameworkAgreement>)
  || mongoose.model<IFrameworkAgreement>("FrameworkAgreement", FrameworkAgreementSchema);
