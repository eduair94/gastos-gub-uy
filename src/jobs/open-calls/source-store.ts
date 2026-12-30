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
  firstSeenAt?: Date | undefined;
  documents?: { url: string }[] | undefined;
}

/** Lo que la sincronización necesita de la base. Los tests pasan una en memoria. */
export interface SourceStore {
  stored(): Promise<StoredCall[]>;
  /** `true` si el llamado es nuevo en la base. `alertBacklog` se guarda sólo en ese caso. */
  save(call: OpenCallProjection, now: Date, alertBacklog?: boolean): Promise<boolean>;
  close(compraIds: string[]): Promise<void>;
}

export const sourceStore = (source: CallSource): SourceStore => ({
  stored: async () => (await OpenCallModel.find({ source })
    .select("compraId sourceUrl status tenderPeriod lastSyncedAt firstSeenAt documents.url").lean()) as unknown as StoredCall[],
  async save({ compraId, tenderPeriod, ...rest }, now, alertBacklog) {
    const res = await OpenCallModel.updateOne(
      { compraId },
      {
        $setOnInsert: { firstSeenAt: now, ...(alertBacklog === undefined ? {} : { alertBacklog }) },
        $set: { ...rest, ...(tenderPeriod?.endDate ? { tenderPeriod } : {}), lastSyncedAt: now },
        // Un campo que falta en `$set` no se borra solo, y la fecha vieja quedaría guardada.
        ...(tenderPeriod?.endDate ? {} : { $unset: { "tenderPeriod.endDate": 1 } }),
      },
      { upsert: true },
    );
    return res.upsertedCount > 0;
  },
  // Sin tocar `lastSyncedAt`: cerrar un plazo vencido no es haber leído el sitio, y `check:freshness` lo mira.
  async close(compraIds) {
    await OpenCallModel.updateMany({ compraId: { $in: compraIds } }, { $set: { status: "closed" } });
  },
});
