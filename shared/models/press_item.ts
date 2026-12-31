import { Schema } from "mongoose";
import { mongoose } from "../connection/database";
import type { NewsSourceType } from "../news-source-type";

/**
 * Un titular publicado por un medio o por Presidencia. Lo escribe src/jobs/press/refresh-press.ts.
 *
 * Guarda medio, título, fecha, sección y enlace. El cuerpo de la nota no se guarda: es la política que
 * publica app/data/agenda.ts.
 */
export interface IPressItem {
  outletId: string;
  sourceType: NewsSourceType;
  title: string;
  url: string;
  section: string | null;
  publishedAt: Date;
  /** Cuándo la vio el sitio. Contesta «qué apareció desde ayer», que la fecha del medio no puede. */
  firstSeenAt: Date;
  political: boolean;
  /** Las palabras del titular, sin tildes. Por acá se busca. */
  terms: string[];
}

const PressItemSchema = new Schema<IPressItem>(
  {
    outletId: { type: String, required: true },
    sourceType: { type: String, required: true },
    title: { type: String, required: true },
    url: { type: String, required: true },
    section: { type: String, default: null },
    publishedAt: { type: Date, required: true },
    firstSeenAt: { type: Date, required: true },
    political: { type: Boolean, required: true, default: false },
    terms: { type: [String], default: [] },
  },
  { collection: "press_items" }
);

export const PressItemModel =
  mongoose.models.PressItem || mongoose.model<IPressItem>("PressItem", PressItemSchema);
