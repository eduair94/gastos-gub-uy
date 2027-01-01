#!/usr/bin/env tsx
/**
 * Avisa una vez por día qué páginas son nuevas, con IndexNow (ver lib/indexnow.ts).
 *
 * El 01-01-2027 Bing no tenía ninguna página del sitio, y los asistentes de IA que buscan con su índice
 * tampoco las veían. Google no usa IndexNow: para Google siguen los sitemaps.
 *
 * Lee lo que entró en las últimas 25 horas por la hora del `_id`, que es la hora de la carga. La fecha de
 * una compra puede ser de meses antes. No escribe en la base.
 *
 * Uso:
 *   npm run submit-indexnow              # cuenta y muestra ejemplos, no avisa
 *   npm run submit-indexnow -- --send
 */
import { PUBLISHED_NOTES } from "../../shared/daily/withdrawn";
import { connectToDatabase, disconnectFromDatabase, mongoose } from "../../shared/connection/database";
import { OpenCallModel, ReleaseModel, SupplierPatternModel } from "../../shared/models";
import { DailyInvestigationModel } from "../../shared/models/daily_investigation";
import { canonicalSupplierRows } from "../../shared/utils/combine-supplier-records";
import { allSupplierSpellings } from "../../shared/utils/supplier-id";
import { supplierPath } from "../../shared/utils/supplier-path";
import { submitIndexNow } from "./lib/indexnow";

/** Una hora más que el período del job: una corrida que se atrasa no deja un hueco. */
const WINDOW_MS = 25 * 60 * 60 * 1000;
const READ_MS = 30_000;

/** Las rutas nuevas desde `since`, de la que más importa a la que menos: el tope corta por el final. */
async function newPaths(since: Date): Promise<string[]> {
  const loaded = { _id: { $gt: mongoose.Types.ObjectId.createFromTime(Math.floor(since.getTime() / 1000)) } };
  const [notes, calls, purchases] = await Promise.all([
    DailyInvestigationModel.find({ ...PUBLISHED_NOTES, publishedAt: { $gte: since } }).select("slug").maxTimeMS(READ_MS).lean(),
    OpenCallModel.find({ firstSeenAt: { $gte: since } }).select("compraId").maxTimeMS(READ_MS).lean(),
    ReleaseModel.find({ ...loaded, "amount.primaryAmount": { $gt: 0 } }).select("id awards.suppliers.id").maxTimeMS(READ_MS).lean(),
  ]);
  const sellers = purchases.flatMap(p => (p.awards ?? []).flatMap(a => (a.suppliers ?? []).flatMap(s => s.id ?? [])));
  // Con todas las grafías del RUT: la URL canónica puede ser la ficha de la otra.
  const records = await SupplierPatternModel.find({ supplierId: { $in: allSupplierSpellings([...new Set(sellers)]) } })
    .select("supplierId lastAwardAt").maxTimeMS(READ_MS).lean();
  return [
    ...notes.map(note => `/investigaciones/diario/${encodeURIComponent(note.slug)}`),
    ...calls.map(call => `/llamados/${encodeURIComponent(call.compraId)}`),
    ...canonicalSupplierRows(records).map(row => supplierPath(row.supplierId)),
    ...purchases.map(purchase => `/contracts/${encodeURIComponent(purchase.id)}`),
  ];
}

async function main(): Promise<void> {
  await connectToDatabase();
  const paths = await newPaths(new Date(Date.now() - WINDOW_MS));
  await disconnectFromDatabase();
  if (!process.argv.includes("--send")) {
    console.log(`${paths.length} páginas nuevas, sin avisar. Ejemplos: ${paths.slice(0, 5).join(" ")} … ${paths.slice(-2).join(" ")}`);
    return;
  }
  console.log(`IndexNow: ${await submitIndexNow(paths)} páginas avisadas de ${paths.length} nuevas`);
}

if (require.main === module) {
  main().then(() => process.exit(0)).catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
