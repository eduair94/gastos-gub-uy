/**
 * Avisa los cambios de los llamados que la gente guardó: otro plazo, documentos nuevos o el final.
 *
 * Corre dentro de `sync-open-calls`, después de sincronizar y antes de despachar.
 *
 * TRAMPA. Primero se guarda el aviso y después `seen`. Al revés, un corte entre los dos pierde el aviso.
 * La clave única del aviso evita el doble cuando la corrida se repite.
 */
import { callChange, FINAL_STATUSES, snapshotMark, snapshotOf } from "../../../shared/alerts/call-change";
import type { CallChange, CallSnapshot } from "../../../shared/alerts/call-change";
import { NotificationModel } from "../../../shared/models/notification";
import { OpenCallModel } from "../../../shared/models/open_call";
import { SavedCallModel } from "../../../shared/models/saved_call";
import type { IOpenCall, NotificationChannel } from "../../../shared/types/monitor";
import { deliveryState, recipientChannels } from "./recipients";

type WatchedCall = Pick<IOpenCall, "compraId" | "status" | "tenderPeriod" | "documents">;

export interface SavedCallRow {
  id: string;
  userId: string;
  compraId: string;
  seen?: CallSnapshot | undefined;
}

export interface ChangeNotice {
  userId: string;
  compraId: string;
  channel: NotificationChannel;
  change: CallChange;
  dedupeKey: string;
}

/** Lo que el control necesita de la base. Los tests pasan una en memoria. */
export interface SavedCallStore {
  saved(): Promise<SavedCallRow[]>;
  calls(compraIds: string[]): Promise<WatchedCall[]>;
  channels(userIds: string[]): Promise<Map<string, NotificationChannel[]>>;
  /** Cuántos avisos son nuevos. */
  enqueue(notices: ChangeNotice[], now: Date): Promise<number>;
  /** `rearm`: el plazo cambió, así que el recordatorio tiene que volver a salir. */
  remember(rows: { id: string; seen: CallSnapshot; rearm: boolean }[]): Promise<void>;
}

export const mongoStore: SavedCallStore = {
  saved: async () => (await SavedCallModel.find({ "seen.status": { $nin: FINAL_STATUSES } })
    .select("userId compraId seen").lean())
    .map((row) => ({ id: String(row._id), userId: row.userId, compraId: row.compraId, seen: row.seen })),
  calls: async (compraIds) => (await OpenCallModel.find({ compraId: { $in: compraIds } })
    .select("compraId status tenderPeriod documents").lean()) as unknown as WatchedCall[],
  channels: recipientChannels,
  async enqueue(notices, now) {
    const res = await NotificationModel.bulkWrite(notices.map(({ dedupeKey, channel, ...rest }) => ({
      updateOne: {
        filter: { dedupeKey },
        update: { $setOnInsert: { type: "change", watchIds: [], dedupeKey, ...rest, ...deliveryState(channel, now) } },
        upsert: true,
      },
    })), { ordered: false });
    return res.upsertedCount ?? 0;
  },
  async remember(rows) {
    await SavedCallModel.bulkWrite(rows.map(({ id, seen, rearm }) => ({
      updateOne: { filter: { _id: id }, update: { $set: { seen }, ...(rearm ? { $unset: { reminderSentAt: 1 } } : {}) } },
    })), { ordered: false });
  },
};

export async function notifySavedCallChanges(
  options: { now?: Date; log?: (message: string) => void; store?: SavedCallStore } = {},
): Promise<{ watched: number; changed: number; enqueued: number }> {
  const now = options.now ?? new Date();
  const store = options.store ?? mongoStore;
  const saved = await store.saved();
  if (!saved.length) return { watched: 0, changed: 0, enqueued: 0 };

  const calls = new Map((await store.calls([...new Set(saved.map((s) => s.compraId))])).map((c) => [c.compraId, c]));
  const changed: { row: SavedCallRow; change: CallChange; key: string }[] = [];
  const updates: { id: string; seen: CallSnapshot; rearm: boolean }[] = [];
  for (const row of saved) {
    const call = calls.get(row.compraId);
    if (!call) continue;
    const next = snapshotOf(call, row.seen);
    const mark = snapshotMark(next);
    if (row.seen && snapshotMark(row.seen) === mark) continue;
    // Lo guardado antes de esta función no tiene `seen`: la primera corrida sólo lo anota.
    const change = row.seen ? callChange(row.seen, call, now) : null;
    // Las dos puntas del cambio: un plazo que vuelve a una fecha anterior es otro aviso.
    if (change) changed.push({ row, change, key: `${snapshotMark(row.seen!)}:${mark}` });
    updates.push({ id: row.id, seen: next, rearm: Boolean(change?.deadline) });
  }

  const channels = changed.length ? await store.channels([...new Set(changed.map((c) => c.row.userId))]) : new Map<string, NotificationChannel[]>();
  const notices = changed.flatMap(({ row: { userId, compraId }, change, key }) =>
    (channels.get(userId) ?? []).map((channel): ChangeNotice => ({
      userId, compraId, channel, change, dedupeKey: `change:${channel}:${userId}:${compraId}:${key}`,
    })));
  const enqueued = notices.length ? await store.enqueue(notices, now) : 0;
  if (updates.length) await store.remember(updates);

  options.log?.(`seguidos: ${saved.length} guardados, ${changed.length} con cambios, ${enqueued} avisos`);
  return { watched: saved.length, changed: changed.length, enqueued };
}
