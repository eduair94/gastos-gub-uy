#!/usr/bin/env tsx

/**
 * Trae del portal las compras que el feed OCDS mensual no publica.
 *
 * QUÉ FALTA. Ocho organismos cargan compras por integración (ver shared/integrated-buyers.ts). El
 * feed las omite hasta el archivo anual de enero. El 22-12-2026 eran 166 de 518 adjudicaciones.
 *
 * LLAMADOS (`--calls`). Una lista trae todos los vigentes. Baja las fichas nuevas y repasa las
 * guardadas una vez por día, por si cambió la fecha de cierre. Corre cada hora, antes de
 * sync-open-calls, que proyecta los llamados y manda las alertas.
 *
 * ADJUDICACIONES (`--awards`). Recorre los días cerrados, del más nuevo al 1 de enero de 2026, y
 * saltea los que ya están en `portal_days`. `--limit` acota las fichas por corrida. Un día se marca
 * según src/jobs/portal/day-rules.ts: con sus compras guardadas y casi ninguna ficha ilegible. Un día
 * vacío sigue además la regla de syncAwards. La lista de un día incluye las compras que cambiaron ese
 * día: por eso repasa una ficha guardada antes del cierre de ese día.
 *
 * RITMO. Un pedido por segundo. Corta si el portal deja de contestar o entrega varias fichas ilegibles
 * seguidas.
 *
 * Usage:
 *   npx tsx src/jobs/sync-portal-releases.ts --calls
 *   npx tsx src/jobs/sync-portal-releases.ts --awards --limit=2500
 *   npx tsx src/jobs/sync-portal-releases.ts --awards --limit=20 --dry-run
 */
import { connectToDatabase, disconnectFromDatabase } from "../../shared/connection/database";
import { isIntegratedCompra, PORTAL_FIRST_DAY } from "../../shared/integrated-buyers";
import { PortalDayModel, ReleaseModel } from "../../shared/models";
import type { IPortalDay } from "../../shared/models/portal_day";
import { sourceInstant } from "../../shared/utils/deadline";
import { DatabaseService } from "../services/database-service";
import { Logger } from "../services/logger-service";
import { ReleaseUploaderNew } from "../uploaders/release-uploader-new";
import { fetchCurrencyRates, fetchUYIRate } from "../utils/amount-calculator";
import { isDayDone, isEmptyWeekday, whyDayStaysOpen } from "./portal/day-rules";
import { awardsListing, lastDays, OPEN_CALLS_LISTING, parseListing, type PortalListing } from "./portal/listing";
import { parsePortalAward, parsePortalCall, UnreadablePageError, type PortalRelease } from "./portal/parse-release";
import { PortalDownError, PortalReader } from "./portal/reader";

/** Un llamado guardado se repasa una vez por día. */
const CALL_RECHECK_MS = 20 * 3_600_000;
const STORE_BATCH = 50;
/** Varias adjudicaciones ilegibles seguidas dicen que el portal cambió de forma. */
const MAX_UNREADABLE_IN_A_ROW = 5;
/** Varios días seguidos con fichas ilegibles cortan la corrida: el problema es el portal y no un día. */
const MAX_UNREADABLE_DAYS_IN_A_ROW = 3;
/** El hueco real más largo que se midió fue de siete días, del 23 al 29-10-2026. */
const MAX_EMPTY_DAYS_IN_A_ROW = 14;
/** Con tantos días hábiles vacíos hasta ayer la corrida falla. En Semana de Turismo puede pasar: se arregla sola. */
const MAX_EMPTY_WEEKDAYS_UP_TO_YESTERDAY = 3;
/** Con más llamados ilegibles que esto, el job tiene que avisar. */
const MAX_REJECTED_SHARE = 0.2;

type Kind = "adjudicacion" | "llamado";

const log = (message: string) => console.log(`[sync-portal-releases] ${message}`);

/**
 * Lo que quedó sin guardar. `stopped`: varias adjudicaciones nuevas seguidas no se pudieron leer.
 * `down`: el portal dejó de contestar, y `unanswered` incluye las que faltó pedir.
 */
interface StoreResult { rejected: string[]; unanswered: string[]; stopped: boolean; down: PortalDownError | null }
interface SyncTotals { fetched: number; stored: number; notAwarded: number; unreachable: number; rejected: string[] }

export class PortalSync {
  private readonly uploader = new ReleaseUploaderNew(new DatabaseService(), new Logger(), "");
  private rates: Awaited<ReturnType<typeof fetchCurrencyRates>> = null;
  private uyi: number | null = null;
  readonly totals: SyncTotals = { fetched: 0, stored: 0, notAwarded: 0, unreachable: 0, rejected: [] };

  constructor(private readonly dryRun: boolean, private readonly reader = new PortalReader()) {}

  async loadRates(): Promise<void> {
    this.rates = await fetchCurrencyRates();
    this.uyi = await fetchUYIRate();
    if (!this.rates?.rates.UYR || !this.uyi) throw new Error("no live exchange rates: not storing totals with the fallback ones");
  }

  async listing(url: string): Promise<PortalListing[]> {
    const { body } = await this.reader.get(url);
    if (!body) throw new Error(`the portal did not answer ${url}`);
    return parseListing(body.toString("utf8"));
  }

  /** Las compras integradas de la lista que faltan, o que se guardaron antes de `staleBefore`. */
  async pending(listed: PortalListing[], kind: Kind, staleBefore: Date): Promise<PortalListing[]> {
    const integrated = listed.filter((entry) => isIntegratedCompra(entry.compraId));
    const stored = await ReleaseModel.collection
      .find({ id: { $in: integrated.map((e) => `${kind}-${e.compraId}`) } }, { projection: { id: 1, webFetchDate: 1 } })
      .toArray();
    const fresh = new Set(stored.filter((r) => r.webFetchDate >= staleBefore).map((r) => r.id));
    return integrated.filter((e) => !fresh.has(`${kind}-${e.compraId}`));
  }

  /**
   * Guarda las compras. Las que ya se sabían ilegibles (`known`) no cuentan para cortar: un día que se
   * repasa trae sólo esas, y cinco seguidas trababan la carga de todos los días anteriores. Los llamados
   * nunca cortan: uno ilegible vuelve cada hora, y cortar deja sin alerta a los que siguen en la lista.
   */
  async store(entries: PortalListing[], kind: Kind, known: ReadonlySet<string> = new Set()): Promise<StoreResult> {
    const rejected: string[] = [];
    const unanswered: string[] = [];
    let unreadableInARow = 0;
    let down: PortalDownError | null = null;
    const mustStop = () => down !== null || (kind === "adjudicacion" && unreadableInARow >= MAX_UNREADABLE_IN_A_ROW);
    for (let i = 0; i < entries.length && !mustStop(); i += STORE_BATCH) {
      const batch: Array<{ entry: PortalListing; release: PortalRelease }> = [];
      for (const [offset, entry] of entries.slice(i, i + STORE_BATCH).entries()) {
        const page = await this.reader[kind === "llamado" ? "call" : "award"](entry.compraId).catch((error) => {
          if (error instanceof PortalDownError) return error;
          throw error;
        });
        // El lote ya leído se guarda igual.
        if (page instanceof PortalDownError) {
          down = page;
          unanswered.push(...entries.slice(i + offset).map((left) => left.compraId));
          break;
        }
        const { pages, notFound } = page;
        this.totals.fetched++;
        if (!pages) {
          if (notFound) rejected.push(entry.compraId);
          else unanswered.push(entry.compraId);
          continue;
        }
        try {
          const release = kind === "llamado" ? parsePortalCall(pages[0]!, entry.compraId) : parsePortalAward(pages, entry.compraId);
          unreadableInARow = 0;
          if (release) batch.push({ entry, release });
          else this.totals.notAwarded++;
        } catch (error) {
          if (!(error instanceof UnreadablePageError)) throw error;
          log(`${entry.compraId}: unreadable page (${error.message})`);
          rejected.push(entry.compraId);
          if (!known.has(entry.compraId)) unreadableInARow++;
          if (mustStop()) break;
        }
      }
      await this.write(batch);
    }
    this.totals.rejected.push(...rejected);
    this.totals.unreachable += unanswered.length;
    return { rejected, unanswered, stopped: mustStop() && !down, down };
  }

  private async write(batch: Array<{ entry: PortalListing; release: PortalRelease }>): Promise<void> {
    if (this.dryRun) {
      for (const { release } of batch) log(`would store ${release.id} (${release.buyer.name}, ${release.awards.length} awards)`);
      return;
    }
    const yearOf = (release: PortalRelease) => Number(release.date.slice(0, 4));
    for (const year of new Set(batch.map(({ release }) => yearOf(release)))) {
      const group = batch.filter(({ release }) => yearOf(release) === year);
      const { uploaded } = await this.uploader.processReleasesFromWeb(
        group.map(({ entry, release }) => ({
          id: release.id,
          title: entry.title,
          publishDate: entry.publishedAt,
          link: entry.link,
          ocdsData: { releases: [release] },
        })),
        this.rates, this.uyi, year, "portal", { remaining: 0 }, "portal",
      );
      // El cargador registra un error de escritura y sigue. Acá un día incompleto no se puede cerrar.
      if (uploaded < group.length) throw new Error(`stored ${uploaded} of ${group.length} releases`);
      this.totals.stored += uploaded;
    }
  }
}

async function syncCalls(sync: PortalSync): Promise<void> {
  const listed = await sync.listing(OPEN_CALLS_LISTING);
  const pending = await sync.pending(listed, "llamado", new Date(Date.now() - CALL_RECHECK_MS));
  log(`${listed.length} open calls listed, ${pending.length} to read`);
  const { rejected, unanswered, down } = await sync.store(pending, "llamado");
  if (down) throw down;
  const integrated = listed.filter((entry) => isIntegratedCompra(entry.compraId)).length;
  if (rejected.length + unanswered.length > Math.max(1, integrated * MAX_REJECTED_SHARE)) {
    throw new Error(`${rejected.length + unanswered.length} of ${integrated} open calls could not be read`);
  }
}

/** Dónde se anota qué días se leyeron. */
export interface PortalDayStore {
  all(): Promise<IPortalDay[]>;
  save(day: IPortalDay): Promise<void>;
}

const mongoDays = (dryRun: boolean): PortalDayStore => ({
  all: () => PortalDayModel.find().lean(),
  save: async (day) => {
    if (!dryRun) await PortalDayModel.replaceOne({ _id: day._id }, day, { upsert: true });
  },
});

const dayBefore = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

const whyOpen = ({ _id: day, listed, integrated, attempts }: IPortalDay, rejected: number, unreachable: number) =>
  whyDayStaysOpen({ day, listed, integrated, rejected, unreachable, attempts });

/**
 * WARNING: una lista vacía no dice sola que ese día no hubo compras. Un portal que dejó de contestar
 * por fecha también la entrega vacía, y un día cerrado no se vuelve a leer. Por eso todo día vacío queda
 * abierto hasta que un día más viejo trae compras en la misma corrida. Ahí se sabe que era un hueco.
 * Un hueco que llega hasta ayer no se cierra: todavía puede ser el portal que dejó de listar lo nuevo.
 */
export async function syncAwards(sync: PortalSync, limit: number, days: PortalDayStore, now = new Date()): Promise<void> {
  const closedDays = lastDays(400, now).slice(1).filter((day) => day >= PORTAL_FIRST_DAY);
  const read = new Map((await days.all()).map((doc) => [doc._id, doc]));
  const pendingDays = closedDays.filter((day) => !read.has(day) || !isDayDone(read.get(day)!, now));
  log(`${pendingDays.length} days to sync, limit ${limit}`);

  const save = async (day: IPortalDay) => {
    read.set(day._id, day);
    await days.save(day);
  };

  const emptyUpToYesterday = (): string[] => {
    const firstWithPurchases = closedDays.findIndex((day) => read.get(day)?.listed !== 0);
    return firstWithPurchases < 0 ? closedDays : closedDays.slice(0, firstWithPurchases);
  };

  let empty: IPortalDay[] = [];
  const confirmGap = async () => {
    const unproven = new Set(emptyUpToYesterday());
    for (const { open: _, ...day } of empty) if (!unproven.has(day._id) && !whyOpen(day, 0, 0)) await save(day);
    empty = [];
  };
  /** Buscá hacia atrás un día con compras que confirme el hueco. Los días cerrados no están entre los pendientes. */
  const probeOlderDays = async () => {
    let older = empty.at(-1)?._id;
    for (let inARow = empty.length; older && empty.length; inARow++) {
      if (inARow >= MAX_EMPTY_DAYS_IN_A_ROW) {
        throw new Error(`${inARow} days in a row came back empty: the portal changed`);
      }
      older = dayBefore(older);
      if ((await sync.listing(awardsListing(older))).length) await confirmGap();
    }
  };

  let unreadableInARow = 0;
  for (const day of pendingDays) {
    const budget = limit - sync.totals.fetched;
    if (budget <= 0) break;
    const previous = read.get(day);
    const attempts = (previous?.open ? previous.attempts : 0) + 1;
    const listed = await sync.listing(awardsListing(day));
    if (!listed.length) {
      log(`${day}: 0 listed (stays open until an older day lists purchases)`);
      // WARNING: contá días del calendario. Los feriados de tres meses juntos no son un portal roto.
      if (empty.length && day !== dayBefore(empty.at(-1)!._id)) await probeOlderDays();
      const doc: IPortalDay = { _id: day, listed: 0, integrated: 0, attempts, open: true, rejected: [], syncedAt: now };
      await save(doc);
      empty.push(doc);
      if (empty.length >= MAX_EMPTY_DAYS_IN_A_ROW) await probeOlderDays();
      continue;
    }
    await confirmGap();

    const pending = await sync.pending(listed, "adjudicacion", sourceInstant(`${day}T23:59:59Z`));
    // Las que ya fallaron van al final: cinco que nunca contestan cortan la corrida, y antes leé el resto.
    const failedBefore = new Set(previous?.rejected);
    pending.sort((a, b) => Number(failedBefore.has(a.compraId)) - Number(failedBefore.has(b.compraId)));
    const { rejected, unanswered, stopped, down } = await sync.store(pending.slice(0, budget), "adjudicacion", failedBefore);

    // Con el límite agotado el día no se terminó de leer: no cuenta como una noche de intento.
    if (pending.length > budget && !down) {
      log(`${day}: ${listed.length} listed, ${pending.length} pending (limit reached)`);
      break;
    }
    const doc: IPortalDay = {
      _id: day, listed: listed.length, integrated: listed.filter((e) => isIntegratedCompra(e.compraId)).length,
      attempts, rejected: [...rejected, ...unanswered], syncedAt: new Date(),
    };
    const why = stopped ? "unreadable pages in a row" : whyOpen(doc, rejected.length, unanswered.length);
    log(`${day}: ${listed.length} listed, ${pending.length} pending${why ? ` (stays open: ${why})` : ""}`);
    await save(why ? { ...doc, open: true } : doc);

    // El intento ya quedó anotado: un día con fichas que nunca contestan se cierra a las tres noches.
    if (down) throw down;

    unreadableInARow = stopped ? unreadableInARow + 1 : 0;
    if (unreadableInARow >= MAX_UNREADABLE_DAYS_IN_A_ROW) {
      throw new Error(`${unreadableInARow} days in a row came back unreadable: the portal changed`);
    }
  }

  await probeOlderDays();
  const stalled = emptyUpToYesterday();
  if (stalled.filter((day) => isEmptyWeekday(day, 0)).length >= MAX_EMPTY_WEEKDAYS_UP_TO_YESTERDAY) {
    throw new Error(`the portal lists nothing since ${stalled.at(-1)}`);
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const limit = Number(args.find((a) => a.startsWith("--limit="))?.slice(8) ?? 2500);
  if (!args.includes("--calls") && !args.includes("--awards")) throw new Error("pass --calls or --awards");
  if (!Number.isInteger(limit) || limit < 1) throw new Error("--limit must be a positive integer");

  await connectToDatabase();
  const sync = new PortalSync(dryRun);
  // Un llamado no tiene montos: una cotización caída no puede demorar las alertas.
  if (args.includes("--calls")) await syncCalls(sync);
  if (args.includes("--awards")) {
    await sync.loadRates();
    await syncAwards(sync, limit, mongoDays(dryRun));
  }

  const { fetched, stored, notAwarded, unreachable, rejected } = sync.totals;
  log(`done: ${fetched} pages, ${stored} stored, ${notAwarded} not awarded, ${unreachable} unreachable, ${rejected.length} rejected ${rejected.slice(0, 20).join(" ")}`);
}

if (require.main === module) {
  main()
    .then(async () => {
      await disconnectFromDatabase();
      process.exit(0);
    })
    .catch(async (error) => {
      console.error("[sync-portal-releases] failed:", error);
      await disconnectFromDatabase().catch(() => {});
      process.exit(1);
    });
}
