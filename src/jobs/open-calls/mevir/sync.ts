/**
 * Pasa a `open_calls` la última lista que el lector de MEVIR mandó al sitio.
 *
 * Corre dentro de `sync-open-calls`, una vez por hora. El lector manda la lista diez minutos antes.
 * No pide nada a MEVIR: ese sitio no contesta fuera de Uruguay.
 *
 * TRAMPA. Después del primer `save` nada puede lanzar: ver la misma trampa en ../cnd/sync.ts.
 */
import { MevirFileModel, MevirReadingModel } from "../../../../shared/models/mevir_reading";
import type { MevirCall } from "../../../../shared/open-calls/mevir-feed";
import { pliegoDocsSignature } from "../../../../shared/pliego/docs-signature";
import { extractDocumentText, summarizableDocuments } from "../../../../shared/services/pliego-extractor";
import { sourceClock } from "../../../../shared/utils/deadline";
import { isAlertBacklog } from "../backlog";
import { LIVE_STATUSES, sourceStore } from "../source-store";
import type { SourceStore } from "../source-store";
import { parseMevirCall } from "./parse";

const HOUR_MS = 3_600_000;
/** Con una lista más vieja que esto sólo se cierran los plazos vencidos. */
const STALE_HOURS = 24;

export interface MevirSyncResult {
  saved: number;
  inserted: number;
  closed: number;
  newlyOpenedCompraIds: string[];
}

export interface MevirSyncOptions {
  now?: Date;
  log?: (message: string) => void;
  reading?: () => Promise<{ calls: MevirCall[]; fetchedAt: Date } | null>;
  store?: SourceStore;
}

export async function syncMevirCalls(options: MevirSyncOptions = {}): Promise<MevirSyncResult> {
  const now = options.now ?? new Date();
  const log = options.log ?? (() => {});
  const store = options.store ?? sourceStore("mevir");
  const reading = await (options.reading ?? (() => MevirReadingModel.findOne({ key: "latest" }).lean()))();
  const result: MevirSyncResult = { saved: 0, inserted: 0, closed: 0, newlyOpenedCompraIds: [] };

  const clock = sourceClock(now);
  const stored = new Map((await store.stored()).map((s) => [s.compraId, s]));
  const isLive = (compraId: string) => LIVE_STATUSES.includes(stored.get(compraId)?.status ?? "closed");

  const fresh = reading && now.getTime() - reading.fetchedAt.getTime() <= STALE_HOURS * HOUR_MS;
  if (!fresh) log(`mevir: la última lista es ${reading ? `del ${reading.fetchedAt.toISOString()}` : "inexistente"}`);

  // Lo viejo se mide contra la primera corrida y no contra hoy: lo publicado durante un corte se avisa.
  const start = new Date(Math.min(now.getTime(), ...[...stored.values()].flatMap((s) => s.firstSeenAt?.getTime() ?? [])));
  const seen = new Set<string>();
  for (const entry of fresh ? reading.calls : []) {
    const call = parseMevirCall(entry, now);
    // Lo terminado entra sólo si acá sigue abierto.
    if (!LIVE_STATUSES.includes(call.status) && !isLive(call.compraId)) continue;
    try {
      call.pliegoDocsSignature = pliegoDocsSignature(summarizableDocuments(call));
      const backlog = isAlertBacklog(call, start);
      const isNew = await store.save(call, now, backlog);
      seen.add(call.compraId);
      result.saved++;
      if (!LIVE_STATUSES.includes(call.status)) result.closed++;
      if (!isNew) continue;
      result.inserted++;
      if (!backlog) result.newlyOpenedCompraIds.push(call.compraId);
    } catch (error) {
      log(`mevir: ${call.compraId}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  const expired = [...stored.values()].filter((s) =>
    !seen.has(s.compraId) && isLive(s.compraId) && s.tenderPeriod?.endDate && s.tenderPeriod.endDate < clock);
  try {
    if (expired.length) await store.close(expired.map((s) => s.compraId));
    result.closed += expired.length;
  } catch (error) {
    log(`mevir: no se cerraron ${expired.length} vencidos: ${error instanceof Error ? error.message : String(error)}`);
  }

  log(`mevir: ${result.saved} guardados, ${result.inserted} nuevos, ${result.closed} cerrados, `
    + `${result.newlyOpenedCompraIds.length} con alerta`);
  return result;
}

/** Saca el texto de los archivos que mandó el lector y borra los bytes. Un archivo ilegible queda con texto vacío. */
export async function readMevirFiles(log: (message: string) => void = () => {}): Promise<number> {
  const waiting = await MevirFileModel.find({ bytes: { $exists: true } }).select("uuid").lean();
  let readable = 0;
  // De a uno: quince archivos de ocho megas no entran juntos en la memoria del job.
  for (const { uuid } of waiting) {
    const file = await MevirFileModel.findOne({ uuid });
    if (!file?.bytes) continue;
    const text = await extractDocumentText({ format: file.mime }, new Uint8Array(file.bytes)) ?? "";
    await MevirFileModel.updateOne({ uuid }, { $set: { text }, $unset: { bytes: 1 } });
    if (text) readable++;
  }
  if (waiting.length) log(`mevir: ${readable} de ${waiting.length} archivos con texto`);
  return readable;
}
