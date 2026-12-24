#!/usr/bin/env tsx
/**
 * Mide la reparación de la MONEDA NULA. Necesita MONGODB_URI, así que `npm test` lo saltea por la
 * convención `.verify.ts`.
 *
 *   npx tsx tests/unit/moneda-nula.verify.ts
 *
 * EL DEFECTO. El feed no codifica «U$S B» ni «U$S P»: esas líneas llegan sin moneda y el cálculo las
 * tomaba como pesos. La regla que lo corrige y su medición están en shared/utils/feed-currency.ts. El
 * job `repair-missing-currency` la aplicó a lo que ya estaba cargado y anotó cada cambio en
 * `currencyRepairs`.
 */
process.env.MONGO_SOCKET_TIMEOUT_MS ||= String(15 * 60 * 1000);

import { connectToDatabase, disconnectFromDatabase, mongoose } from "../../shared/connection/database";
import { MISSING_CURRENCY_IS_USD_SINCE } from "../../shared/utils/feed-currency";

/** Verificados uno por uno contra la ficha oficial: todos dicen «U$S B». */
const CASOS_VERIFICADOS = ["717053", "742800", "902464", "1012959", "1126716"];

async function main(): Promise<void> {
  await connectToDatabase();
  const rel = mongoose.connection.db!.collection("releases");

  console.log("=== casos verificados a mano contra comprasestatales.gub.uy ===");
  for (const id of CASOS_VERIFICADOS) {
    const r: any = await rel.findOne(
      { id: `adjudicacion-${id}` },
      { projection: { id: 1, date: 1, amount: 1, "awards.items.unit.value": 1, "awards.items.quantity": 1, "awards.suppliers.name": 1 } }
    );
    if (!r) { console.log(`  ${id}: no está en el corpus`); continue; }
    const item = (r.awards ?? []).flatMap((a: any) => a.items ?? [])[0];
    const proveedor = (r.awards ?? []).flatMap((a: any) => (a.suppliers ?? []).map((s: any) => s.name))[0];
    const unit = item?.unit?.value?.amount;
    const qty = item?.quantity;
    console.log(
      `  compra ${id} · ${String(r.date).slice(4, 15)} · ${String(proveedor).slice(0, 30)}\n` +
      `     guardado: ${(Number(r.amount?.primaryAmount) / 1e6).toFixed(2)}M UYU · moneda ${JSON.stringify(r.amount?.currency ?? null)} / ítem ${JSON.stringify(item?.unit?.value?.currency ?? null)}\n` +
      `     ficha oficial: ${qty} × U$S ${unit} = USD ${(Number(qty) * Number(unit)).toLocaleString("es-UY")}`
    );
  }

  console.log("\n=== compras reparadas ===");
  const [reparadas] = await rel
    .aggregate([
      { $match: { "currencyRepairs.0": { $exists: true } } },
      {
        $group: {
          _id: null,
          n: { $sum: 1 },
          antes: { $sum: { $first: "$currencyRepairs.previousPrimaryAmount" } },
          ahora: { $sum: "$amount.primaryAmount" },
        },
      },
    ])
    .toArray();
  console.log(`  ${reparadas?.n ?? 0} compras · antes ${((reparadas?.antes ?? 0) / 1e6).toFixed(0)}M UYU · ahora ${((reparadas?.ahora ?? 0) / 1e6).toFixed(0)}M UYU`);

  const pendientes = await rel.countDocuments({
    date: { $gte: MISSING_CURRENCY_IS_USD_SINCE },
    "awards.items": { $elemMatch: { "unit.value.currency": null, "unit.value.amount": { $nin: [0, null] } } },
  });
  console.log(`  sin moneda desde 2013: ${pendientes}`);
  if (pendientes) process.exitCode = 1;

  await disconnectFromDatabase();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
