import { Schema } from "mongoose";
import { mongoose } from "../connection/database";

/** La última corrida de un trabajo del cronserver que se retoma si un deploy la corta. */
export interface ICronRun {
  /** El nombre del trabajo, p. ej. `analytics`. */
  _id: string;
  startedAt: Date;
  /** Ausente mientras corre, y también si el proceso murió antes de terminar. */
  finishedAt?: Date | undefined;
}

const CronRunSchema = new Schema<ICronRun>(
  {
    _id: { type: String, required: true },
    startedAt: { type: Date, required: true },
    finishedAt: { type: Date },
  },
  { collection: "cron_runs" },
);

export const CronRunModel = (mongoose.models.CronRun
  || mongoose.model<ICronRun>("CronRun", CronRunSchema)) as mongoose.Model<ICronRun>;
