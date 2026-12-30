/**
 * Trae a `open_calls` las licitaciones que Salto Grande publica en su propio sitio.
 *
 * Corre dentro de `sync-open-calls`, una vez por hora. Cada corrida lee la página. Lee el aviso
 * de un llamado sólo si es nuevo, si cambió su lista de documentos o cada `REREAD_HOURS` horas.
 *
 * TRAMPA. Después del primer `save` nada puede lanzar: ver la misma trampa en ../cnd/sync.ts.
 */
import { pliegoDocsSignature } from "../../../../shared/pliego/docs-signature";
import { summarizableDocuments } from "../../../../shared/services/pliego-extractor";
import { sourceClock } from "../../../../shared/utils/deadline";
import { createSiteReader, readPage } from "../../lib/comprasestatales-reader";
import type { SiteReader } from "../../lib/comprasestatales-reader";
import { officialDocumentText } from "../../lib/official-document";
import { LIVE_STATUSES, sourceStore } from "../source-store";
import type { SourceStore, StoredCall } from "../source-store";
import { mentionsCall, noticeDeadline, parseSgList, SG_LIST, sgCall } from "./parse";
import type { SgListed } from "./parse";

const REREAD_HOURS = 6;
const HOUR_MS = 3_600_000;

export interface SgSyncOptions {
  now?: Date;
  log?: (message: string) => void;
  read?: SiteReader;
  textOf?: (file: Buffer) => Promise<string>;
  store?: SourceStore;
}

function needsReading(listed: SgListed, stored: StoredCall | undefined, now: Date): boolean {
  if (!stored?.lastSyncedAt || !stored.documents) return true;
  // Se cerró antes del plazo y la página lo muestra: se cerró por error.
  const endDate = stored.tenderPeriod?.endDate;
  if (!LIVE_STATUSES.includes(stored.status) && !(endDate && endDate < sourceClock(now))) return true;
  const urls = (documents: { url: string }[]) => documents.map((d) => d.url).join("\n");
  return urls(stored.documents) !== urls(listed.documents) || now.getTime() - stored.lastSyncedAt.getTime() > REREAD_HOURS * HOUR_MS;
}

export async function syncSaltoGrandeCalls(options: SgSyncOptions = {}): Promise<{ inserted: number; newlyOpenedCompraIds: string[] }> {
  const now = options.now ?? new Date();
  const log = options.log ?? (() => {});
  const read = options.read ?? createSiteReader({ timeoutMs: 30_000 });
  const textOf = options.textOf ?? officialDocumentText;
  const store = options.store ?? sourceStore("saltogrande");
  const result = { inserted: 0, newlyOpenedCompraIds: [] as string[] };

  // El plazo vencido se cierra antes de pedir nada: no depende de que el sitio conteste.
  const clock = sourceClock(now);
  const stored = await store.stored();
  const live = stored.filter((s) => LIVE_STATUSES.includes(s.status));
  const expired = live.filter((s) => s.tenderPeriod?.endDate && s.tenderPeriod.endDate < clock);
  if (expired.length) await store.close(expired.map((s) => s.compraId));

  const page = await readPage(read, SG_LIST);
  const listed = parseSgList(page);
  // La página muestra lo que está en curso. Lo que sacó de ahí terminó.
  const gone = live.filter((s) => !expired.includes(s) && !listed.some((l) => l.compraId === s.compraId));
  // Uno que la página nombra y la lista no trae es un cambio del sitio, no un final.
  const ended = gone.filter((s) => !mentionsCall(page, s.compraId));
  if (ended.length) await store.close(ended.map((s) => s.compraId));
  if (ended.length < gone.length) log(`saltogrande: ${gone.length - ended.length} siguen en la página y no se pudieron leer`);

  const byId = new Map(stored.map((s) => [s.compraId, s]));
  let saved = 0;
  for (const entry of listed) {
    if (!needsReading(entry, byId.get(entry.compraId), now)) continue;
    try {
      const text = async (url: string): Promise<string> => {
        const { body } = await read(url);
        if (!body) throw new Error(`no se pudo leer ${url}`);
        return textOf(body);
      };
      const of = (type: string) => entry.documents.filter((d) => d.documentType === type);
      let announced: Date | null = null;
      for (const notice of of("tenderNotice")) announced = noticeDeadline(await text(notice.url)) ?? announced;
      if (!announced) throw new Error("ningún aviso dice el plazo");
      const call = sgCall(entry, announced, now);
      // Un llamado que ya venció y no está en la base no le sirve a nadie.
      if (!LIVE_STATUSES.includes(call.status) && !byId.has(call.compraId)) continue;
      call.pliegoDocsSignature = pliegoDocsSignature(summarizableDocuments(call));
      // El sitio no dice cuándo publicó. Lo que trae la primera corrida entra sin alerta.
      const isNew = await store.save(call, now, stored.length === 0);
      saved++;
      if (!isNew) continue;
      result.inserted++;
      if (stored.length) result.newlyOpenedCompraIds.push(call.compraId);
    } catch (error) {
      log(`saltogrande: ${entry.compraId}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  log(`saltogrande: ${listed.length} en curso, ${saved} leídos, ${result.inserted} nuevos, ${expired.length + ended.length} cerrados`);
  return result;
}
