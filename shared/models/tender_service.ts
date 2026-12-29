import { Schema } from "mongoose";
import { mongoose } from "../connection/database";

/**
 * El control automático de `/comparativa`. Lo escribe `src/jobs/check-tender-services.ts`.
 *
 * `listed` es un servicio con ficha en `app/data/comparativa-alertas.ts`: acá va sólo lo que se mide
 * solo. `found` es un servicio que apareció en Google y todavía no tiene ficha. `rejected` es un sitio
 * que se leyó y no es un servicio: se guarda para no leerlo de nuevo cada semana.
 */
export type TenderServiceKind = "listed" | "found" | "rejected";

export interface ITenderService {
  /** El `id` de la ficha en `listed`; el dominio en los otros dos. */
  key: string;
  kind: TenderServiceKind;
  url: string;
  /** Controles seguidos sin respuesta. Cero: respondió en el último. */
  failedChecks: number;
  lastOkAt: Date | null;
  checkedAt: Date;
  /** `listed`: los precios de la ficha que ya no están en su página. */
  missingPrices: string[];
  /** `listed`: los precios que la página publica ahora, leídos cuando faltó uno. */
  newPrices: string[];
  /** `found`: el nombre, una frase textual de su sitio y su precio. */
  name: string | null;
  quote: string | null;
  price: string | null;
  /** `rejected`: por qué no entró. */
  reason: string | null;
  firstSeenAt: Date;
  /** `found` y `rejected`: cuándo lo leyó el modelo. Vacío en un `rejected` que no se pudo abrir. */
  judgedAt: Date | null;
}

const TenderServiceSchema = new Schema<ITenderService>(
  {
    key: { type: String, required: true },
    kind: { type: String, required: true },
    url: { type: String, required: true },
    failedChecks: { type: Number, default: 0 },
    lastOkAt: { type: Date, default: null },
    checkedAt: { type: Date, required: true },
    missingPrices: { type: [String], default: [] },
    newPrices: { type: [String], default: [] },
    name: { type: String, default: null },
    quote: { type: String, default: null },
    price: { type: String, default: null },
    reason: { type: String, default: null },
    firstSeenAt: { type: Date, required: true },
    judgedAt: { type: Date, default: null },
  },
  { collection: "tender_services" }
);

// Lo construye scripts/ensure-indexes.ts: autoIndex está apagado.
TenderServiceSchema.index({ key: 1 }, { unique: true });

export const TenderServiceModel =
  mongoose.models.TenderService || mongoose.model<ITenderService>("TenderService", TenderServiceSchema);
