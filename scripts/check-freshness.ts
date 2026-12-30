#!/usr/bin/env tsx
/**
 * Avisa qué colección dejó de actualizarse. Sólo lee.
 *
 * El 13-10-2026 comprasestatales.gub.uy empezó a contestar 403 a un user agent que enlaza a GitHub.
 * Los oferentes y el catálogo de artículos quedaron diez semanas viejos. El cron registraba el error y
 * nadie lo leía. Sale con código 1 si algo está vencido.
 *
 * Run: npm run check:freshness
 */
import { connectToDatabase, disconnectFromDatabase, mongoose } from "../shared/connection/database";

const DAY = 24 * 60 * 60 * 1000;

/** El campo que dice cuándo se escribió, y cuántos días puede tener. Cada tope es su cron más un margen. */
const LIMITS: Array<{ name: string; field: string; days: number; only?: Record<string, unknown> }> = [
  { name: "open_calls", field: "lastSyncedAt", days: 1 },
  // La CND es otro sitio. Sin su propia fila, el feed al día tapa que dejó de leerse.
  { name: "open_calls", field: "lastSyncedAt", days: 1, only: { source: "cnd" } },
  // Salto Grande tiene pocos llamados y puede pasar días sin ninguno abierto.
  { name: "open_calls", field: "lastSyncedAt", days: 14, only: { source: "saltogrande" } },
  { name: "framework_agreements", field: "checkedAt", days: 2 },
  // La manda un equipo de Uruguay. Si se apaga, nada más lo avisa.
  { name: "mevir_readings", field: "fetchedAt", days: 1 },
  { name: "dashboard_metrics", field: "calculatedAt", days: 1 },
  { name: "filter_data", field: "lastUpdated", days: 1 },
  { name: "anomalies", field: "detectedAt", days: 2 },
  { name: "call_bidders", field: "probedAt", days: 3 },
  { name: "organism_group_stats", field: "calculatedAt", days: 9 },
  { name: "dept_indicators", field: "calculatedAt", days: 9 },
  { name: "spending_trend", field: "calculatedAt", days: 2 },
  { name: "topic_spending", field: "calculatedAt", days: 9 },
  { name: "sice_import_state", field: "checkedAt", days: 9 },
  { name: "derived_casos", field: "builtAt", days: 2 },
  { name: "reiteracion_docs", field: "fetchedAt", days: 9 },
  { name: "rupe_registry", field: "loadedAt", days: 33 },
  { name: "tender_forecast", field: "generatedAt", days: 33 },
];

async function main(): Promise<void> {
  await connectToDatabase();
  const stale: string[] = [];
  for (const { name: collection, field, days, only } of LIMITS) {
    const name = only ? `${collection} ${JSON.stringify(only)}` : collection;
    const [newest] = await mongoose.connection.db!.collection(collection)
      .find({ ...only, [field]: { $type: "date" } }, { projection: { [field]: 1 } }).sort({ [field]: -1 }).limit(1).toArray();
    const at = newest?.[field] as Date | undefined;
    const age = at ? (Date.now() - at.getTime()) / DAY : Infinity;
    const ok = age <= days;
    if (!ok) stale.push(name);
    console.log(`${ok ? "ok     " : "VENCIDA"} ${name}: ${at ? `${age.toFixed(1)} días` : `sin ${field}`} (tope ${days})`);
  }
  await disconnectFromDatabase();
  if (stale.length) {
    console.error(`Sin actualizar: ${stale.join(", ")}`);
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
