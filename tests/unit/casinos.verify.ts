#!/usr/bin/env tsx
/**
 * Repite contra la base las cifras de /investigaciones/casinos. Necesita MONGODB_URI, así que `npm test`
 * lo saltea por la convención `.verify.ts`.
 *
 *   npx tsx tests/unit/casinos.verify.ts
 */
import assert from "node:assert/strict";
import { connectToDatabase, disconnectFromDatabase, mongoose } from "../../shared/connection/database";
import { DGC_METHODS, DGC_OPS_RUBROS, DGC_STATS, DGC_TOP_SUPPLIERS } from "../../app/data/investigaciones";

const BUYER = "5-13";
/** Arrendamiento de sala y arrendamiento de local. */
const LEASES = new Set(["66501", "15004"]);
/** Sólo deciden la proporción entre renglones de una misma compra. */
const WEIGHTS: Record<string, number> = { UYU: 1, USD: 40, EUR: 45, UYI: 6.4 };
/** Casinos adjudica todas las semanas: la página puede quedar a 3 % de la base. */
const TOLERANCE = 0.03;

const near = (published: number, measured: number, label: string): void => {
  console.log(`  ${label}: publicado ${published.toLocaleString("es-UY")} · base ${Math.round(measured).toLocaleString("es-UY")}`);
  assert.ok(Math.abs(published / measured - 1) <= TOLERANCE, `${label} quedó viejo`);
};

async function main(): Promise<void> {
  await connectToDatabase();
  const releases = mongoose.connection.db!.collection("releases");
  const awards = await releases.find({ "buyer.id": BUYER, tag: "award" }, {
    projection: { date: 1, "amount.primaryAmount": 1, "awards.suppliers": 1, "awards.items.quantity": 1, "awards.items.unit.value": 1, "awards.items.classification.id": 1 },
  }).toArray();

  const purchasesByCode = new Map<string, number>();
  const bySupplier = new Map<string, number>();
  let recent = 0, spend = 0, leases = 0, leaseSpend = 0;
  for (const release of awards) {
    const lines = (release.awards ?? []).flatMap((award: any) => (award.items ?? []).map((item: any) => ({
      supplier: String(award.suppliers?.[0]?.name ?? "").replace(/\s+/g, " "),
      code: String(item.classification?.id),
      weight: (item.quantity || 1) * (item.unit?.value?.amount ?? 0) * (WEIGHTS[item.unit?.value?.currency] ?? 1),
    })));
    for (const code of new Set<string>(lines.map((line: any) => line.code))) purchasesByCode.set(code, (purchasesByCode.get(code) ?? 0) + 1);
    if (release.date.getUTCFullYear() < 2015) continue;

    const total = release.amount?.primaryAmount ?? 0;
    const weight = lines.reduce((sum: number, line: any) => sum + line.weight, 0);
    recent++;
    spend += total;
    if (lines.some((line: any) => LEASES.has(line.code))) leases++;
    for (const line of lines) {
      const share = weight ? (total * line.weight) / weight : 0;
      bySupplier.set(line.supplier, (bySupplier.get(line.supplier) ?? 0) + share);
      if (LEASES.has(line.code)) leaseSpend += share;
    }
  }

  near(DGC_STATS.awards, awards.length, "adjudicaciones");
  near(DGC_STATS.awardsSince2015, recent, "adjudicaciones desde 2015");
  near(DGC_STATS.spendSince2015, spend, "monto desde 2015");
  near(DGC_STATS.leases, leases, "alquileres");
  near(DGC_STATS.leaseSpend, leaseSpend, "monto de los alquileres");
  near(DGC_STATS.rubros, purchasesByCode.size, "artículos");
  for (const rubro of DGC_OPS_RUBROS) near(rubro.lines, purchasesByCode.get(rubro.code) ?? 0, rubro.desc_es);
  const kalteAndHru = (bySupplier.get("KALTE S.A.") ?? 0) + (bySupplier.get("HRU S.A.") ?? 0);
  near(DGC_TOP_SUPPLIERS[0]!.spend, kalteAndHru, "KALTE y HRU");

  const calls = await releases.find({ "buyer.id": BUYER, tag: "tender" }, { projection: { "tender.procurementMethodDetails": 1 } }).toArray();
  near(DGC_STATS.calls, calls.length, "llamados");
  const tenders = calls.filter((call) => call.tender?.procurementMethodDetails === "Licitación Pública").length;
  near(DGC_METHODS.find((method) => method.key === "publica")!.n, tenders, "licitaciones públicas");
  assert.equal(DGC_METHODS.reduce((sum, method) => sum + method.n, 0), DGC_STATS.calls);
  console.log("✅ casinos");
}

main()
  .catch((error) => { console.error("❌", error); process.exitCode = 1; })
  .finally(() => disconnectFromDatabase());
