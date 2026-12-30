import { Schema } from "mongoose";
import type { Model } from "mongoose";
import { mongoose } from "../connection/database";
import { IOpenCall } from "../types/monitor";

// The merged, live view of a tender call ("llamado"), keyed by `compraId`
// (= id_compra). Projected from the already-ingested `releases` collection by
// src/jobs/sync-open-calls.ts — a small, hot, purpose-indexed surface for the
// matching + browse + calendar workloads, decoupled from the 2.17M `releases`.
//
// NEVER derive the government source link from `id`; use callSourceUrl(call) from
// shared/utils/ocid.ts — ids diverge on aclaración/ajuste records.

const ItemSchema = new Schema(
  {
    description: { type: String },
    classificationId: { type: String },
    classificationLabel: { type: String },
    quantity: { type: Number },
    unit: {
      id: { type: String },
      name: { type: String },
    },
  },
  { _id: false }
);

const DocumentSchema = new Schema(
  {
    title: { type: String },
    url: { type: String, required: true },
    format: { type: String },
    datePublished: { type: Date },
    documentType: { type: String },
  },
  { _id: false }
);

const PliegoSummarySchema = new Schema(
  {
    objeto: { type: String },
    requisitosClave: { type: [String], default: undefined },
    documentacionRequerida: { type: [String], default: undefined },
    formaCotizacion: { type: String },
    plazos: {
      recepcionOfertas: { type: String },
      aperturaOfertas: { type: String },
      consultas: { type: String },
    },
    plazoEjecucion: { type: String },
    garantias: { type: String },
    criteriosEvaluacion: { type: [String], default: undefined },
    montoReferencia: { type: String },
    observaciones: { type: [String], default: undefined },
    model: { type: String },
    generatedAt: { type: Date },
    sourceDocs: { type: [String], default: undefined },
    unreadableDocs: { type: [String], default: undefined },
    disclaimer: { type: String },
    // Signature of the supported pliego documents this summary was built from; compared against
    // the call's pliegoDocsSignature to invalidate a stale summary on modification.
    docsSignature: { type: String },
  },
  { _id: false }
);

const OpenCallSchema = new Schema<IOpenCall>(
  {
    compraId: { type: String, required: true },
    // Falta en un llamado que no viene del feed. Ése trae `source` y `sourceUrl`.
    ocid: { type: String },
    source: { type: String, enum: ["cnd", "mevir", "saltogrande"] },
    sourceUrl: { type: String },
    alertBacklog: { type: Boolean },
    latestReleaseId: { type: String },
    sourceReleaseIds: { type: [String], default: [] },

    title: { type: String, required: true },
    description: { type: String },
    buyer: {
      id: { type: String },
      name: { type: String },
    },
    procuringEntity: {
      id: { type: String },
      name: { type: String },
    },
    // The contracting unit's official contact (from parties[].contactPoint).
    // Public data published by the agency on comprasestatales.gub.uy.
    contact: {
      name: { type: String },
      telephone: { type: String },
      faxNumber: { type: String },
      email: { type: String },
    },
    // OCDS enum — internal only, never displayed (DESIGN.md). Show
    // procurementMethodDetails (the Spanish name) instead.
    procurementMethod: { type: String },
    procurementMethodDetails: { type: String },

    status: {
      type: String,
      required: true,
      enum: ["open", "clarification", "amended", "closed", "awarded", "cancelled"],
      default: "open",
    },
    publishDate: { type: Date },
    tenderPeriod: {
      startDate: { type: Date },
      endDate: { type: Date }, // reception deadline
    },
    enquiryPeriod: {
      startDate: { type: Date },
      endDate: { type: Date },
    },

    items: { type: [ItemSchema], default: [] },
    // Deduped classification ids — the category match key (multikey index).
    classificationSet: { type: [String], default: [] },
    // Normalized concat(title, description, item descriptions, labels) for the
    // keyword text index. default_language 'none' (built in ensure-indexes).
    searchText: { type: String, default: "" },
    estimatedValue: { type: Number },
    currency: { type: String },

    documents: { type: [DocumentSchema], default: [] },
    // Marker: the deterministic pliego URL has been probed once for this call
    // (the OCDS feed often omits the pliego the HTML page shows). Set on success
    // OR miss so a docs-empty call is never re-probed every sync. Never blocks a
    // real feed document — feed docs always win. See jobs/open-calls/pliego-probe.
    documentsProbedAt: { type: Date },
    // Current supported-document signature, refreshed by the projection every sync. A
    // change vs aiSummary.docsSignature means the pliego was modified → regenerate.
    pliegoDocsSignature: { type: String },
    aiSummary: { type: PliegoSummarySchema, default: undefined },
    // Mongo-backed lease for one on-demand generation per compraId. The lease
    // survives multiple tabs/workers and expires if a process dies mid-run.
    aiSummaryGeneration: {
      status: { type: String, enum: ["running", "complete", "failed"] },
      leaseId: { type: String },
      startedAt: { type: Date },
      leaseUntil: { type: Date },
      finishedAt: { type: Date },
      lastError: { type: String },
      model: { type: String },
      lastActivityAt: { type: Date },
      receivedChars: { type: Number },
    },
    awardRef: {
      releaseId: { type: String },
      ocid: { type: String },
      awardedAt: { type: Date },
    },

    firstSeenAt: { type: Date },
    lastSyncedAt: { type: Date },
  },
  { timestamps: true, collection: "open_calls" }
);

// Ensured by scripts/ensure-indexes.ts. The text index name is fixed so the
// script and any future migration stay in sync (one text index per collection).
OpenCallSchema.index({ compraId: 1 }, { unique: true });
OpenCallSchema.index({ classificationSet: 1 });
OpenCallSchema.index({ "tenderPeriod.endDate": 1 });
OpenCallSchema.index({ "buyer.id": 1 });
OpenCallSchema.index({ status: 1, "tenderPeriod.endDate": 1 });
OpenCallSchema.index({ firstSeenAt: -1 });

export const OpenCallModel: Model<IOpenCall> =
  (mongoose.models.OpenCall as Model<IOpenCall>) || mongoose.model<IOpenCall>("OpenCall", OpenCallSchema);
