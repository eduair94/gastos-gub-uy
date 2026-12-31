import { Schema } from "mongoose";
import { mongoose } from "../connection/database";
import { REPLY_CAUSES } from "../info-requests/reply";
import { IAnomaly } from "../types/database";

// Anomaly Schema
const AnomalySchema = new Schema<IAnomaly>(
  {
    type: {
      type: String,
      required: true,
      enum: ["price_spike", "unusual_supplier", "high_frequency", "suspicious_amount", "outlier_quantity"],
    },
    severity: {
      type: String,
      required: true,
      enum: ["low", "medium", "high", "critical"],
    },
    // Numeric mirror of `severity` (1=low .. 4=critical). Sorting on the
    // `severity` STRING orders critical < high < low < medium, so 'low'
    // outranks 'high'. Sort on severityRank instead.
    severityRank: { type: Number },
    releaseId: { type: String, required: true },
    awardId: { type: String },
    description: { type: String, required: true },
    detectedValue: { type: Number, required: true },
    expectedRange: {
      min: { type: Number, required: true },
      max: { type: Number, required: true },
    },
    confidence: { type: Number, required: true, min: 0, max: 1 },
    // Currency of detectedValue/expectedRange. Never assume UYU.
    currency: { type: String },
    sourceYear: { type: Number },
    dataVersion: { type: String },
    // When the detector LAST confirmed this finding. Restamped on every run, so it answers
    // "is this still true?" — not "is this new?". Previously declared on IAnomaly but absent from
    // this schema, so mongoose strict mode silently stripped it on every write.
    detectedAt: { type: Date },
    // When this finding was FIRST seen. Written via $setOnInsert and never updated, which is what
    // makes "recent anomalies" mean newly discovered ones. Keying that off detectedAt reported
    // every anomaly as recent, because a full rescan restamps them all.
    firstDetectedAt: { type: Date },
    metadata: {
      supplierName: { type: String },
      buyerName: { type: String },
      itemDescription: { type: String },
      itemClassification: {
        id: { type: String },
        description: { type: String },
        scheme: { type: String },
        // SICE catalog enrichment (src/jobs/detect-anomalies loadCatalog). Declared
        // explicitly or mongoose strict mode silently strips them on write — the same
        // trap noted above for detectedAt/aiVerdict.
        canonicalName: { type: String },
        rubroPath: { type: String },
        rubro: { type: String },
        subrubro: { type: String },
      },
      itemUnit: {
        id: { type: String },
        name: { type: String },
        // Official catalog unit + whether the line unit differs from it (a precision
        // signal fed to the AI triage). Declared so strict mode keeps them.
        officialUnit: { type: String },
        mismatch: { type: Boolean },
      },
      itemQuantity: { type: Number },
      baselineN: { type: Number },
      zScore: { type: Number },
      year: { type: Number },
      amount: { type: Number },
      currency: { type: String },
      sourceFileName: { type: String },
      // Legal price schedule this item was judged against (timbre profesional today). Declared
      // explicitly or mongoose strict mode silently strips it on write — the same trap that dropped
      // detectedAt and aiVerdict. Written by src/jobs/detect-anomalies.ts only for prices that are
      // OFF the schedule; a price on the schedule is not an anomaly at all.
      officialTariff: {
        source: { type: String },
        sourceUrl: { type: String },
        year: { type: Number },
        semester: { type: Number },
        values: { type: [Number], default: undefined },
        nearest: { type: Number },
        aboveLegalMax: { type: Boolean },
        bundle: { type: [{ _id: false, value: { type: Number }, count: { type: Number } }], default: undefined },
      },
    },
    // Lo que contestó el organismo a un pedido de la Ley 18.381. Lo escribe
    // src/jobs/info-requests/replies.ts en cada corrida, con una cita textual ya comprobada.
    officialReply: {
      cause: { type: String, enum: REPLY_CAUSES },
      // El organismo explicó el precio: el hallazgo deja de estar «sin explicación».
      explains: { type: Boolean },
      quote: { type: String },
      at: { type: Date },
      requestId: { type: String },
    },
    // Second-stage LLM triage. Advisory only — never overrides the statistical
    // flag, only annotates it. Declared explicitly so mongoose strict mode does
    // not silently strip it on write (the same trap that dropped detectedAt).
    // Written by src/jobs/score-anomalies-ai.ts.
    aiVerdict: {
      explainable: { type: String, enum: ["yes", "no", "uncertain"] },
      category: {
        type: String,
        enum: ["cantidad-baja", "producto-distinto", "marca-especializado", "urgencia", "servicio-incluido", "error-carga", "moneda-erronea", "sin-explicacion", "otro"],
      },
      reason: { type: String },
      // Journalist/researcher-facing detail: the full analysis + the individually-checkable points.
      analysis: { type: String },
      evidence: { type: [String], default: undefined },
      confidence: { type: Number, min: 0, max: 1 },
      model: { type: String },
      // Mirror of the anomaly's dataVersion at scoring time, so the job can
      // re-triage only findings that actually changed since the last verdict.
      dataVersion: { type: String },
      scoredAt: { type: Date },
      // Provenance: what extra context informed the verdict, so a reader can re-check it.
      usedFeatures: { type: Number },
      documents: {
        type: [new Schema({ type: { type: String }, url: { type: String }, format: { type: String } }, { _id: false })],
        default: undefined,
      },
    },
  },
  {
    timestamps: true,
    collection: "anomalies",
  }
);

AnomalySchema.index({ type: 1, severity: 1 });
AnomalySchema.index({ releaseId: 1 });
AnomalySchema.index({ createdAt: -1 });
AnomalySchema.index({ confidence: -1 });
AnomalySchema.index({ sourceYear: 1, severityRank: -1 });
AnomalySchema.index({ "metadata.supplierName": 1 });
AnomalySchema.index({ detectedAt: -1 });
AnomalySchema.index({ firstDetectedAt: -1 });
// Serves the "sin explicación" view: the unexplained flags, worst first.
AnomalySchema.index({ "aiVerdict.explainable": 1, severityRank: -1 });



// Export models - use singleton pattern to avoid recompilation issues
export const AnomalyModel = mongoose.model<IAnomaly>("Anomaly", AnomalySchema);
