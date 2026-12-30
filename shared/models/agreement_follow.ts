import { Schema } from "mongoose";
import type { Model } from "mongoose";
import { mongoose } from "../connection/database";
import type { AgreementSeen } from "../framework-agreements";

/** Una persona que pidió aviso del vencimiento de un convenio marco. */
export interface IAgreementFollow {
  userId: string;
  compraId: string;
  seen: AgreementSeen;
}

const AgreementFollowSchema = new Schema<IAgreementFollow>(
  {
    userId: { type: String, required: true },
    compraId: { type: String, required: true },
    seen: { type: new Schema({ validUntil: { type: Date, required: true }, stage: Number }, { _id: false }), required: true },
  },
  { timestamps: true, collection: "agreement_follows" }
);

export const AgreementFollowModel: Model<IAgreementFollow> =
  (mongoose.models.AgreementFollow as Model<IAgreementFollow>)
  || mongoose.model<IAgreementFollow>("AgreementFollow", AgreementFollowSchema);
