/**
 * Recuerda qué corrida quedó cortada.
 *
 * Un deploy reinicia el cronserver y mata al trabajo en curso. El 24-12-2026 un deploy de las 18:30 cortó
 * la analítica, y sus totales esperaban hasta las 00:30.
 */
import { connectToDatabase } from "../../../shared/connection/database";
import { CronRunModel, type ICronRun } from "../../../shared/models";

export async function markStarted(job: string): Promise<void> {
  await connectToDatabase();
  await CronRunModel.replaceOne({ _id: job }, { startedAt: new Date() }, { upsert: true });
}

export async function markFinished(job: string): Promise<void> {
  await connectToDatabase();
  await CronRunModel.updateOne({ _id: job }, { $set: { finishedAt: new Date() } });
}

/** Un trabajo sin registro nunca terminó con este control: también se corre. */
export const isInterrupted = (run: Pick<ICronRun, "finishedAt"> | null): boolean => !run?.finishedAt;

export async function wasInterrupted(job: string): Promise<boolean> {
  await connectToDatabase();
  return isInterrupted(await CronRunModel.findById(job).lean());
}
