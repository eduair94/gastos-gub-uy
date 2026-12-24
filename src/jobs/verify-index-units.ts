#!/usr/bin/env tsx

/**
 * Distingue la Unidad Reajustable de la Unidad Indexada con la ficha oficial.
 *
 * El feed publica las dos con el mismo código, `UYI`. Una UR vale unas 290 UI. Medido el 24-12-2026:
 * 618 compras en `UYI`, y cerca de la mitad de la muestra estaba en UR. La compra i459026 (36.720 UR,
 * unos 70 millones de pesos) figuraba como $ 242.961.
 *
 * El job lee la ficha y reescribe a `UYR` los renglones cuyo precio está en UR. Marca cada compra con
 * `indexUnitCheckedAt` y la repasa sólo si el feed la vuelve a publicar. En régimen lee unas pocas
 * fichas por semana. Una ficha que no contesta o que no trae ese precio queda como estaba.
 *
 * Usage:
 *   npx tsx src/jobs/verify-index-units.ts --limit=700 [--commit]
 */
import { connectToDatabase, disconnectFromDatabase } from "../../shared/connection/database";
import { ReleaseModel } from "../../shared/models";
import type { IAward } from "../../shared/types/database";
import { compraIdFromOcid } from "../../shared/utils/ocid";
import { hasVerifiedOverride } from "../../shared/utils/verified-override";
import { calculateTotalAmounts, fetchCurrencyRates, fetchUYIRate } from "../utils/amount-calculator";
import { portalPrices } from "./portal/parse-release";
import { PortalReader } from "./portal/reader";

/** Pasa a `UYR` los renglones en `UYI` que la ficha publica en UR. Devuelve cuáles, como `adjudicación.renglón`. */
export function applyOfficialUnits(awards: IAward[], prices: ReturnType<typeof portalPrices>): string[] {
  const inUR = new Set(prices.filter((p) => p.currency === "UYR").map((p) => p.amount));
  const inOther = new Set(prices.filter((p) => p.currency !== "UYR").map((p) => p.amount));
  const changed: string[] = [];
  for (const [a, award] of awards.entries()) {
    for (const [i, item] of (award.items ?? []).entries()) {
      const value = item.unit?.value;
      // Un mismo precio en dos monedas no se puede atribuir.
      if (!value || value.currency !== "UYI" || !inUR.has(value.amount) || inOther.has(value.amount)) continue;
      value.currency = "UYR";
      changed.push(`${a}.${i}`);
    }
  }
  return changed;
}

async function main(): Promise<void> {
  const commit = process.argv.includes("--commit");
  const limit = Number(process.argv.find((a) => a.startsWith("--limit="))?.slice(8) ?? 700);
  await connectToDatabase();

  const rates = await fetchCurrencyRates();
  const uyi = await fetchUYIRate();
  if (!rates?.rates.UYR || !uyi) throw new Error("no live exchange rates: not recomputing with the fallback ones");

  const releases = ReleaseModel.collection;
  const pending = await releases.find({
    "amount.currencies": "UYI",
    $or: [{ indexUnitCheckedAt: { $exists: false } }, { $expr: { $gt: ["$webFetchDate", "$indexUnitCheckedAt"] } }],
  }, { projection: { id: 1, ocid: 1, awards: 1, amount: 1, webFetchDate: 1 } }).limit(limit).toArray();

  const reader = new PortalReader();
  let fixed = 0;
  let unread = 0;
  for (const release of pending) {
    const compraId = compraIdFromOcid(release.ocid);
    if (!compraId) continue;
    const { pages, notFound } = await reader.award(compraId);
    if (!pages && !notFound) {
      unread++;
      continue;
    }

    const changed = pages ? applyOfficialUnits(release.awards, portalPrices(pages)) : [];
    const $set: Record<string, unknown> = { indexUnitCheckedAt: new Date() };
    const update: Record<string, unknown> = { $set };
    if (changed.length) {
      fixed++;
      const previousPrimaryAmount = release.amount?.primaryAmount ?? null;
      update.$push = { currencyRepairs: { from: "UYI", to: "UYR", lines: changed, previousPrimaryAmount, repairedAt: new Date() } };
      $set.awards = release.awards;
      if (!hasVerifiedOverride(release)) {
        const amount = calculateTotalAmounts(release.awards, rates, uyi, { includeVersionInfo: true });
        $set.amount = amount;
        console.log(`[verify-index-units] ${release.id}: ${Math.round(previousPrimaryAmount ?? 0)} -> ${Math.round(amount.primaryAmount)} UYU`);
      }
    }
    // Si el cargador la reescribió mientras tanto, esa versión se lee en la corrida siguiente.
    if (commit) await releases.updateOne({ _id: release._id, webFetchDate: release.webFetchDate ?? null }, update);
  }
  console.log(`[verify-index-units] ${pending.length} checked, ${fixed} were in UR, ${unread} unread${commit ? "" : " (DRY RUN)"}`);
}

if (require.main === module) {
  main()
    .then(async () => {
      await disconnectFromDatabase();
      process.exit(0);
    })
    .catch(async (error) => {
      console.error("[verify-index-units] failed:", error);
      await disconnectFromDatabase().catch(() => {});
      process.exit(1);
    });
}
