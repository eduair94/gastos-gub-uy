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
 * según src/jobs/portal/day-rules.ts: con sus compras guardadas y casi ninguna ficha ilegible. La lista de un día incluye las compras que
 * cambiaron ese día: por eso repasa una ficha guardada antes del cierre de ese día.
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
/** Varios días seguidos así cortan la corrida: el problema es el portal y no un día. */
const MAX_BROKEN_DAYS_IN_A_ROW = 3;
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

async function syncAwards(sync: PortalSync, limit: number, dryRun: boolean): Promise<void> {
  const closedDays = lastDays(400).slice(1).filter((day) => day >= PORTAL_FIRST_DAY);
  const read = new Map((await PortalDayModel.find().lean()).map((doc) => [doc._id, doc]));
  const pendingDays = closedDays.filter((day) => !read.has(day) || !isDayDone(read.get(day)!));
  log(`${pendingDays.length} days to sync, limit ${limit}`);

  let brokenInARow = 0;
  for (const day of pendingDays) {
    const budget = limit - sync.totals.fetched;
    if (budget <= 0) break;
    const previous = read.get(day);
    const listed = await sync.listing(awardsListing(day));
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
    const attempts = (previous?.open ? previous.attempts : 0) + 1;
    const integrated = listed.filter((e) => isIntegratedCompra(e.compraId)).length;
    const why = stopped ? "unreadable pages in a row" : whyDayStaysOpen({
      day, listed: listed.length, integrated, rejected: rejected.length, unreachable: unanswered.length, attempts,
    });
    log(`${day}: ${listed.length} listed, ${pending.length} pending${why ? ` (stays open: ${why})` : ""}`);
    if (!dryRun) {
      await PortalDayModel.replaceOne({ _id: day }, {
        listed: listed.length, integrated, attempts, ...(why ? { open: true } : {}),
        rejected: [...rejected, ...unanswered], syncedAt: new Date(),
      }, { upsert: true });
    }

    // El intento ya quedó anotado: un día con fichas que nunca contestan se cierra a las tres noches.
    if (down) throw down;

    brokenInARow = stopped || isEmptyWeekday(day, listed.length) ? brokenInARow + 1 : 0;
    if (brokenInARow >= MAX_BROKEN_DAYS_IN_A_ROW) {
      throw new Error(`${brokenInARow} days in a row came back empty or unreadable: the portal changed`);
    }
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
    await syncAwards(sync, limit, dryRun);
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
