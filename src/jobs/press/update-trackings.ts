#!/usr/bin/env tsx
/**
 * Suma a cada seguimiento las notas y las votaciones nuevas. No usa ningún modelo.
 *
 * Lee sólo lo que el archivo vio desde la corrida anterior. Un tema recién abierto lee desde su fecha.
 *
 *   npm run update-trackings
 *   npm run update-trackings -- --dry-run
 */
import { connectToDatabase, disconnectFromDatabase } from "../../../shared/connection/database";
import { ParlSessionModel, PressItemModel, TrackingModel } from "../../../shared/models";
import { CURATED_TRACKINGS } from "../../../shared/press/seed";
import { advance, OVERLAP_MS, withStored, type FoundNote, type FoundSession } from "../../../shared/press/update";
import type { Tracking } from "../../../shared/types/tracking";

/** Una sesión se resume días después: se vuelven a mirar las de los últimos 45 días. */
const SESSION_WINDOW_MS = 45 * 24 * 60 * 60 * 1000;

async function main(): Promise<void> {
  const dryRun = process.argv.includes("--dry-run");
  const now = new Date();
  await connectToDatabase();

  const stored = await TrackingModel.find({ status: { $in: ["publicado", "cerrado", "retirado"] } }, { _id: 0, __v: 0 }).lean<Tracking[]>();
  const curated = CURATED_TRACKINGS.map(seed => withStored(seed, stored.find(t => t.slug === seed.slug)));
  const active = [...curated, ...stored.filter(t => t.origin === "automatico")].filter(t => t.status !== "retirado");
  if (!active.length) return;

  // Una lectura para todos los temas, desde el que más atrás quedó.
  const fresh = active.filter(t => !t.checkedAt);
  const since = new Date(Math.min(...active.map(t => (t.checkedAt ? t.checkedAt.getTime() - OVERLAP_MS : t.since.getTime()))));
  const [notes, sessions] = await Promise.all([
    PressItemModel.find(
      fresh.length ? { publishedAt: { $gte: since } } : { firstSeenAt: { $gte: since } },
      { _id: 0, outletId: 1, sourceType: 1, title: 1, url: 1, section: 1, publishedAt: 1, firstSeenAt: 1 },
    ).lean<FoundNote[]>(),
    ParlSessionModel.find(
      { sessionDate: { $gte: fresh.length ? since : new Date(now.getTime() - SESSION_WINDOW_MS) }, "votes.0": { $exists: true } },
      { _id: 0, videoId: 1, chamber: 1, sessionDate: 1, votes: 1 },
    ).lean<FoundSession[]>(),
  ]);

  for (const tracking of active) {
    const next = advance(tracking, notes, sessions, now);
    const added = next.events.filter(e => !tracking.events.some(o => o.key === e.key));
    console.log(`${tracking.slug}: ${added.length} hechos nuevos, ${next.events.length} en total, ${next.status}`);
    if (dryRun) {
      for (const e of added) console.log(`  ${e.date.toISOString().slice(0, 10)} ${e.kind}: ${e.text}`);
      continue;
    }
    // El estado no se pisa si una persona retiró el tema durante la corrida.
    await TrackingModel.updateOne({ slug: next.slug, status: { $ne: "retirado" } }, { $set: next }, { upsert: !stored.some(t => t.slug === next.slug) });
  }
}

if (require.main === module) {
  main()
    .catch((error) => {
      console.error("❌ update-trackings falló:", error instanceof Error ? error.message : error);
      process.exitCode = 1;
    })
    .finally(() => disconnectFromDatabase());
}
