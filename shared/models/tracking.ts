import { Schema } from "mongoose";
import { mongoose } from "../connection/database";
import type { Bilingual, MatchTerm, Tracking, TrackingEvent, TrackingQuote, TrackingSource } from "../types/tracking";

/**
 * Un tema político con su cronología y sus fuentes. Lo publica /seguimientos.
 *
 * Los curados nacen en shared/press/seed. Los automáticos los abre src/jobs/press/open-trackings.ts.
 * A los dos les suma hechos src/jobs/press/update-trackings.ts.
 */
const bilingual = () => new Schema<Bilingual>({ es: { type: String, required: true }, en: { type: String, required: true } }, { _id: false });

const SourceSchema = new Schema<TrackingSource>({ name: { type: String, required: true }, url: { type: String, required: true } }, { _id: false });

const EventSchema = new Schema<TrackingEvent>(
  {
    key: { type: String, required: true },
    date: { type: Date, required: true },
    kind: { type: String, required: true },
    text: { type: String, required: true },
    textEn: { type: String, default: null },
    sources: { type: [SourceSchema], default: [] },
    outletId: { type: String, default: null },
    sourceType: { type: String, default: null },
  },
  { _id: false }
);

const QuoteSchema = new Schema<TrackingQuote>(
  {
    cite: { type: String, required: true },
    text: { type: String, required: true },
    note: { type: bilingual(), default: null },
    source: { type: SourceSchema, required: true },
  },
  { _id: false }
);

const TrackingSchema = new Schema<Tracking>(
  {
    slug: { type: String, required: true },
    origin: { type: String, required: true },
    status: { type: String, required: true },
    title: { type: bilingual(), required: true },
    question: { type: bilingual(), required: true },
    summary: { type: bilingual(), required: true },
    quotes: { type: [QuoteSchema], default: [] },
    events: { type: [EventSchema], default: [] },
    unknowns: { type: [bilingual()], default: [] },
    corrections: { type: [new Schema({ date: { type: Date, required: true }, text: { type: bilingual(), required: true } }, { _id: false })], default: [] },
    matchTerms: { type: [new Schema<MatchTerm>({ term: { type: String, required: true }, rare: { type: Boolean, required: true } }, { _id: false })], default: [] },
    lawNumber: { type: String, default: null },
    since: { type: Date, required: true },
    checkedAt: { type: Date, default: null },
    openedAt: { type: Date, required: true },
    lastEventAt: { type: Date, required: true },
    officialKey: { type: String, default: null },
    rejectedReasons: { type: [String], default: [] },
    model: { type: String, default: null },
    answer: { type: String, default: null },
  },
  { collection: "trackings" }
);

export const TrackingModel = mongoose.models.Tracking || mongoose.model<Tracking>("Tracking", TrackingSchema);
