#!/usr/bin/env tsx
/**
 * El archivo de titulares: lee el feed de cada medio y guarda las notas nuevas.
 *
 * Un pedido por medio y por corrida, con nuestra identificación. Un medio que falla no frena a los
 * demás. Si uno lleva un día sin lectura buena, la corrida termina en error y Sentry avisa.
 *
 *   npm run refresh-press
 *   npm run refresh-press -- --dry-run
 */
import { connectToDatabase, disconnectFromDatabase } from "../../../shared/connection/database";
import { PressItemModel, PressOutletModel, type IPressItem } from "../../../shared/models";
import { newItems, staleOutlets } from "../../../shared/press/archive";
import { OUTLETS, type Outlet } from "../../../shared/press/outlets";
import { parseFeed, type PressNote } from "../../../shared/press/parse";
import { SITE_USER_AGENT } from "../lib/comprasestatales-reader";

const FETCH_TIMEOUT_MS = 25_000;

interface Reading { outlet: Outlet; notes: PressNote[]; error: string | null }

async function read(outlet: Outlet, now: Date): Promise<Reading> {
  try {
    const res = await fetch(outlet.url, {
      headers: { "User-Agent": SITE_USER_AGENT },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) return { outlet, notes: [], error: `HTTP ${res.status}` };
    const notes = parseFeed(await res.text(), outlet, now);
    // Un 200 sin ninguna nota es una página de error o un feed que cambió de forma.
    return { outlet, notes, error: notes.length ? null : "el feed no trajo notas" };
  } catch (error) {
    return { outlet, notes: [], error: error instanceof Error ? error.message : String(error) };
  }
}

async function save({ outlet, notes, error }: Reading, now: Date): Promise<number> {
  const urls = notes.map(n => n.url);
  const known = new Set((await PressItemModel.find({ url: { $in: urls } }, { url: 1, _id: 0 }).lean()).map((d: { url: string }) => d.url));
  const rows: IPressItem[] = newItems(notes, outlet, known, now);
  if (rows.length) {
    // Upsert y no insert: si dos corridas se pisan, la segunda no falla por la clave única.
    await PressItemModel.bulkWrite(
      rows.map(row => ({ updateOne: { filter: { url: row.url }, update: { $setOnInsert: row }, upsert: true } })),
      { ordered: false },
    );
  }
  await PressOutletModel.updateOne(
    { outletId: outlet.id },
    { $set: { lastTriedAt: now, lastError: error, ...(error ? {} : { lastOkAt: now }) }, $setOnInsert: { since: now } },
    { upsert: true },
  );
  return rows.length;
}

async function main(): Promise<void> {
  const dryRun = process.argv.includes("--dry-run");
  const now = new Date();
  const readings = await Promise.all(OUTLETS.map(outlet => read(outlet, now)));

  if (dryRun) {
    for (const r of readings) {
      const political = newItems(r.notes, r.outlet, new Set(), now).filter(i => i.political).length;
      console.log(`${r.outlet.id.padEnd(18)} ${String(r.notes.length).padStart(4)} notas  ${String(political).padStart(3)} políticas  ${r.error ?? "ok"}`);
    }
    return;
  }

  await connectToDatabase();
  const added = await Promise.all(readings.map(r => save(r, now)));
  for (const r of readings) if (r.error) console.warn(`⚠️ ${r.outlet.id}: ${r.error}`);
  console.log(`Prensa: ${added.reduce((a, b) => a + b, 0)} titulares nuevos de ${readings.filter(r => !r.error).length}/${OUTLETS.length} medios`);

  const stale = staleOutlets(await PressOutletModel.find({ outletId: { $in: OUTLETS.map(o => o.id) } }).lean(), now);
  if (stale.length) throw new Error(`Sin lectura buena en 24 horas: ${stale.join(", ")}`);
}

if (require.main === module) {
  main()
    .catch((error) => {
      console.error("❌ refresh-press falló:", error instanceof Error ? error.message : error);
      process.exitCode = 1;
    })
    .finally(() => disconnectFromDatabase());
}
