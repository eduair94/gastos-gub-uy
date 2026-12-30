/** Los llamados guardados de un sitio oficial que no es Compras Estatales (`open_calls.source`). */
import { OpenCallModel } from "../../../shared/models/open_call";
import type { CallSource, OpenCallStatus } from "../../../shared/types/monitor";
import type { OpenCallProjection } from "./project";

export const LIVE_STATUSES: OpenCallStatus[] = ["open", "clarification", "amended"];

export interface StoredCall {
  compraId: string;
  sourceUrl?: string | undefined;
  status: OpenCallStatus;
  tenderPeriod?: { endDate?: Date | undefined } | undefined;
  lastSyncedAt?: Date | undefined;
}

/** Lo que la sincronización necesita de la base. Los tests pasan una en memoria. */
export interface SourceStore {
  stored(): Promise<StoredCall[]>;
  /** `true` si el llamado es nuevo en la base. */
  save(call: OpenCallProjection, now: Date): Promise<boolean>;
  close(compraIds: string[]): Promise<void>;
}

export const sourceStore = (source: CallSource): SourceStore => ({
  stored: async () => (await OpenCallModel.find({ source })
    .select("compraId sourceUrl status tenderPeriod lastSyncedAt").lean()) as unknown as StoredCall[],
  async save({ compraId, ...rest }, now) {
    const res = await OpenCallModel.updateOne(
      { compraId },
      { $setOnInsert: { firstSeenAt: now }, $set: { ...rest, lastSyncedAt: now } },
      { upsert: true },
    );
    return res.upsertedCount > 0;
  },
  // Sin tocar `lastSyncedAt`: cerrar un plazo vencido no es haber leído el sitio, y `check:freshness` lo mira.
  async close(compraIds) {
    await OpenCallModel.updateMany({ compraId: { $in: compraIds } }, { $set: { status: "closed" } });
  },
});
