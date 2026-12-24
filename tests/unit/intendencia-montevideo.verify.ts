#!/usr/bin/env tsx
/**
 * Repite contra la base las cifras de /investigaciones/intendencia-montevideo. Necesita MONGODB_URI, así
 * que `npm test` lo saltea por la convención `.verify.ts`.
 *
 *   npx tsx tests/unit/intendencia-montevideo.verify.ts
 */
import assert from "node:assert/strict";
import { connectToDatabase, disconnectFromDatabase, mongoose } from "../../shared/connection/database";
import { IM_CATEGORIES, IM_CONSULTORIA, IM_LEDGER, IM_STATS } from "../../app/data/investigaciones-im";

/** Las palabras que definen cada rubro. La ropa de trabajo no es merchandising: quedó afuera. */
const RUBROS: Record<string, RegExp> = {
  publicidad: /publicid|publicitar|propaganda/i,
  eventos: /espect[aá]culo|\beventos?\b|festival|escenario|carnaval/i,
  mobiliario: /\bmuebles?\b|\bmobiliario|decoraci/i,
  catering: /catering|\blunch\b|refrigerio/i,
  consultoria: /consultor/i,
};
const FLOOR_UYU = 50_000;
/** Las correcciones siguen llegando: la página puede quedar a 2 % de la base. */
const TOLERANCE = 0.02;

interface Purchase { id: string; amount: number; descriptions: string[] }

const near = (published: number, measured: number, label: string): void => {
  console.log(`  ${label}: publicado ${published.toLocaleString("es-UY")} · base ${Math.round(measured).toLocaleString("es-UY")}`);
  assert.ok(Math.abs(published / measured - 1) <= TOLERANCE, `${label} quedó viejo`);
};

async function main(): Promise<void> {
  await connectToDatabase();
  const rows = await mongoose.connection.db!.collection("releases").find(
    { "buyer.id": "98-1", tag: "award", date: { $gte: new Date("2012-01-01"), $lt: new Date("2026-01-01") }, "amount.primaryAmount": { $gt: 0 } },
    { projection: { id: 1, "amount.primaryAmount": 1, "awards.items.classification.description": 1 } },
  ).toArray();
  const purchases: Purchase[] = rows.map((r) => ({
    id: String(r.id).replace("adjudicacion-", ""),
    amount: r.amount.primaryAmount,
    descriptions: (r.awards ?? []).flatMap((a: any) => (a.items ?? []).map((i: any) => i.classification?.description ?? "")),
  }));

  const amounts = purchases.map((p) => p.amount).sort((a, b) => a - b);
  near(IM_STATS.comprasTotal, amounts.reduce((sum, a) => sum + a, 0), "total");
  near(IM_STATS.contracts, amounts.length, "compras");
  near(IM_STATS.medianContract, amounts[amounts.length >> 1]!, "mediana");

  const of = (key: string): Purchase[] =>
    purchases.filter((p) => p.amount > FLOOR_UYU && p.descriptions.some((d) => RUBROS[key]!.test(d)));
  for (const { key, spend } of [...IM_CATEGORIES, { key: "consultoria", spend: IM_CONSULTORIA.spend }]) {
    near(spend, of(key).reduce((sum, p) => sum + p.amount, 0), key);
  }

  const largest = [...new Map(IM_CATEGORIES.flatMap(({ key }) => of(key)).map((p) => [p.id, p])).values()]
    .sort((a, b) => b.amount - a.amount).slice(0, IM_LEDGER.length).map((p) => p.id);
  assert.deepEqual([...largest].sort(), IM_LEDGER.map((row) => row.id).sort(), "el cuadro no tiene las de mayor monto");
  console.log("✅ intendencia-montevideo");
}

main().then(disconnectFromDatabase, async (error) => {
  console.error(error);
  await disconnectFromDatabase().catch(() => undefined);
  process.exit(1);
});
