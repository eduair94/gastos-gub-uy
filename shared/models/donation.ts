import { Schema } from "mongoose";
import type { Model } from "mongoose";
import { mongoose } from "../connection/database";
import type { DonationCurrency, DonationProvider, DonationStatus } from "../donations/donation";

// Un aporte al sitio. `status` lo escribe sólo shared/donations/settle.ts, con un pago leído del proveedor.
//
// No guarda ningún dato personal: ni nombre, ni correo, ni IP. Quién aportó está en el panel del proveedor.
export interface IDonation {
  /** `clt-` + 32 hex. Viaja al proveedor como referencia del pago. */
  _id: string;
  provider: DonationProvider;
  amount: number;
  currency: DonationCurrency;
  status: DonationStatus;
  /** El id de la orden o preferencia en el proveedor. */
  providerRef?: string | undefined;
  /** `mp:<id>` o `pp:<id>` del pago que decidió el estado. */
  paymentId?: string | undefined;
  /** La última vez que se le preguntó al proveedor. */
  checkedAt?: Date | undefined;
  paidAt?: Date | undefined;
  createdAt: Date;
  updatedAt: Date;
}

const DonationSchema = new Schema<IDonation>(
  {
    _id: { type: String, required: true },
    provider: { type: String, required: true, enum: ["mercadopago", "paypal"] },
    amount: { type: Number, required: true },
    currency: { type: String, required: true, enum: ["UYU", "USD"] },
    status: { type: String, required: true, enum: ["open", "pending", "paid", "rejected", "refunded"], default: "open" },
    providerRef: { type: String },
    paymentId: { type: String },
    checkedAt: { type: Date },
    paidAt: { type: Date },
  },
  { timestamps: true, collection: "donations" },
);

// Índice real: scripts/ensure-indexes.ts (autoIndex está apagado).
DonationSchema.index({ status: 1, createdAt: -1 });

export const DonationModel: Model<IDonation> =
  (mongoose.models.Donation as Model<IDonation>)
  || mongoose.model<IDonation>("Donation", DonationSchema);
