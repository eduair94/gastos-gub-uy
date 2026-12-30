/**
 * Trae a `open_calls` los llamados que la CND publica en su propio sitio.
 *
 * Corre dentro de `sync-open-calls`, una vez por hora. Cada corrida lee las listas. Lee una ficha sólo
 * si es nueva, si cambió el plazo o si la última lectura tiene más de `REREAD_HOURS` horas.
 */
import { OpenCallModel } from "../../../../shared/models/open_call";
import { pliegoDocsSignature } from "../../../../shared/pliego/docs-signature";
import type { OpenCallStatus } from "../../../../shared/types/monitor";
import { sourceClock } from "../../../../shared/utils/deadline";
import { createSiteReader } from "../../lib/comprasestatales-reader";
import type { SiteReader } from "../../lib/comprasestatales-reader";
import type { OpenCallProjection } from "../project";
import { isAlertBacklog } from "../backlog";
import { CND_LISTS, CND_ORIGIN, isPersonalHiring, parseCndCall, parseCndList } from "./parse";
import type { CndListed } from "./parse";

/** Cuatro páginas de 20 por lista. El 29-12-2026 los vigentes ocupaban las dos primeras. */
const PAGES_PER_LIST = 4;
/** Una enmienda no cambia la lista. Se ve al volver a leer la ficha. */
const REREAD_HOURS = 6;
const HOUR_MS = 3_600_000;
const PAUSE_MS = 400;
const LIVE: OpenCallStatus[] = ["open", "clarification", "amended"];

export interface StoredCall {
  compraId: string;
  sourceUrl?: string | undefined;
  status: OpenCallStatus;
  tenderPeriod?: { endDate?: Date | undefined } | undefined;
  lastSyncedAt?: Date | undefined;
}

/** Lo que la sincronización necesita de la base. Los tests pasan una en memoria. */
export interface CndStore {
  stored(): Promise<StoredCall[]>;
  /** `true` si el llamado es nuevo en la base. */
  save(call: OpenCallProjection, now: Date): Promise<boolean>;
  close(compraIds: string[]): Promise<void>;
}

export interface CndResult {
  listed: number;
  read: number;
  inserted: number;
  closed: number;
  newlyOpenedCompraIds: string[];
}

/** Los llamados que siguen recibiendo ofertas y no buscan una persona. */
export function biddable(listed: CndListed[], now: Date): CndListed[] {
  const clock = sourceClock(now);
  const byUrl = new Map(listed.map((entry) => [entry.url, entry]));
  return [...byUrl.values()].filter((e) => !e.finished && e.endDate >= clock && !isPersonalHiring(e.title));
}

export function needsReading(entry: CndListed, stored: StoredCall | undefined, now: Date): boolean {
  if (!stored?.lastSyncedAt || !LIVE.includes(stored.status)) return true;
  return stored.tenderPeriod?.endDate?.getTime() !== entry.endDate.getTime()
    || now.getTime() - stored.lastSyncedAt.getTime() > REREAD_HOURS * HOUR_MS;
}

export const mongoStore: CndStore = {
  stored: async () => (await OpenCallModel.find({ source: "cnd" })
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
};

export interface CndSyncOptions {
  now?: Date;
  log?: (message: string) => void;
  read?: SiteReader;
  store?: CndStore;
  pauseMs?: number;
}

export async function syncCndCalls(options: CndSyncOptions = {}): Promise<CndResult> {
  const now = options.now ?? new Date();
  const log = options.log ?? (() => {});
  const read = options.read ?? createSiteReader({ timeoutMs: 20_000 });
  const store = options.store ?? mongoStore;
  const pauseMs = options.pauseMs ?? PAUSE_MS;
  const pause = () => new Promise((resolve) => setTimeout(resolve, pauseMs));
  const result: CndResult = { listed: 0, read: 0, inserted: 0, closed: 0, newlyOpenedCompraIds: [] };

  // El plazo vencido se cierra antes de pedir nada: no depende de que el sitio conteste.
  const clock = sourceClock(now);
  const stored = await store.stored();
  const live = stored.filter((s) => LIVE.includes(s.status));
  const expired = live.filter((s) => s.tenderPeriod?.endDate && s.tenderPeriod.endDate < clock);
  if (expired.length) await store.close(expired.map((s) => s.compraId));
  result.closed += expired.length;

  const listed: CndListed[] = [];
  for (const list of CND_LISTS) {
    for (let page = 0; page < PAGES_PER_LIST; page++) {
      const { body } = await read(`${CND_ORIGIN}${list}?page=${page}`);
      if (!body) throw new Error(`llamados.cnd.org.uy no entregó ${list}?page=${page}`);
      const html = body.toString("utf8");
      // Después de la última página el sitio contesta sin tabla. En la primera eso es una falla.
      if (page > 0 && !html.includes("<tbody")) break;
      listed.push(...parseCndList(html));
      await pause();
    }
  }

  const byUrl = new Map(stored.map((s) => [s.sourceUrl, s]));
  const open = biddable(listed, now);
  result.listed = open.length;
  const seen = new Set<string>();

  for (const entry of open) {
    const known = byUrl.get(entry.url);
    if (known) seen.add(known.compraId);
    if (!needsReading(entry, known, now)) continue;
    const { body } = await read(entry.url);
    await pause();
    const call = body ? parseCndCall(body.toString("utf8"), entry.url, now) : null;
    if (!call) {
      log(`cnd: no se pudo leer ${entry.url}`);
      continue;
    }
    result.read++;
    seen.add(call.compraId);
    call.pliegoDocsSignature = pliegoDocsSignature(call.documents);
    if (!(await store.save(call, now))) continue;
    result.inserted++;
    if (LIVE.includes(call.status) && !isAlertBacklog(call, now)) result.newlyOpenedCompraIds.push(call.compraId);
  }

  // Terminó antes del plazo: el sitio lo marca con un resultado o lo quita (404).
  const finished = new Set(listed.filter((e) => e.finished).map((e) => e.url));
  const gone: string[] = [];
  for (const call of live) {
    if (seen.has(call.compraId) || expired.includes(call) || !call.sourceUrl) continue;
    if (finished.has(call.sourceUrl) || (await read(call.sourceUrl)).notFound) gone.push(call.compraId);
  }
  if (gone.length) await store.close(gone);
  result.closed += gone.length;

  log(`cnd: ${result.listed} vigentes, ${result.read} fichas leídas, ${result.inserted} nuevas, `
    + `${result.closed} cerradas, ${result.newlyOpenedCompraIds.length} con alerta`);
  return result;
}
