/** Lo que el lector de MEVIR dejó en el sitio: la última lista y el texto de los archivos. */
import { Schema } from "mongoose";
import type { Model } from "mongoose";
import { mongoose } from "../connection/database";
import type { MevirCall } from "../open-calls/mevir-feed";

/** Un solo documento: cada lectura reemplaza a la anterior. */
export interface IMevirReading {
  key: "latest";
  calls: MevirCall[];
  fetchedAt: Date;
}

/** `bytes` espera al job. El job guarda `text` y borra `bytes`. `text` vacío es un archivo sin texto. */
export interface IMevirFile {
  uuid: string;
  mime: string;
  bytes?: Buffer | undefined;
  text?: string | undefined;
  receivedAt: Date;
}

const MevirReadingSchema = new Schema<IMevirReading>({
  key: { type: String, required: true },
  calls: { type: Schema.Types.Mixed, required: true },
  fetchedAt: { type: Date, required: true },
} as Record<keyof IMevirReading, unknown>, { versionKey: false });

const MevirFileSchema = new Schema<IMevirFile>({
  uuid: { type: String, required: true },
  mime: { type: String, required: true },
  bytes: { type: Buffer },
  text: { type: String },
  receivedAt: { type: Date, required: true },
}, { versionKey: false });

export const MevirReadingModel: Model<IMevirReading> =
  (mongoose.models.MevirReading as Model<IMevirReading>)
  || mongoose.model<IMevirReading>("MevirReading", MevirReadingSchema, "mevir_readings");

export const MevirFileModel: Model<IMevirFile> =
  (mongoose.models.MevirFile as Model<IMevirFile>)
  || mongoose.model<IMevirFile>("MevirFile", MevirFileSchema, "mevir_files");
