#!/usr/bin/env tsx

/**
 * Escribe la moneda que el feed no publicó y recalcula el total de esas compras.
 *
 * La regla y su medición están en shared/utils/feed-currency.ts. Los cargadores ya la aplican a lo
 * nuevo. Este job repara lo que entró antes: unas 36.000 compras desde 2013.
 *
 * AUDITORÍA. Cada compra tocada guarda en `currencyRepairs` los renglones que cambió, la moneda
 * anterior y el total anterior. Para deshacer, devolvé la moneda a esos renglones y recalculá.
 *
 * ORDEN. Corre antes de correct-lumpsum-artifacts: un total que pasa a dólares puede cruzar el piso
 * de ese control, y la ficha oficial tiene que frenarlo antes de que la analítica lo sume.
 *
 * COSTO. La primera corrida recorre `releases` (67 s medidos en producción). Al terminar deja la marca
 * en `data_repairs`, y las siguientes salen sin leer nada. Un corte a mitad se retoma solo: lo ya
 * reparado no vuelve a coincidir con el filtro.
 *
 * Usage:
 *   npx tsx src/jobs/repair-missing-currency.ts            # sólo informa
 *   npx tsx src/jobs/repair-missing-currency.ts --commit
 */
import type { AnyBulkWriteOperation, Document } from "mongodb";
import { connectToDatabase, disconnectFromDatabase } from "../../shared/connection/database";
import { DataRepairModel, ReleaseModel } from "../../shared/models";
import { fillMissingCurrency, MISSING_CURRENCY_IS_USD_SINCE } from "../../shared/utils/feed-currency";
import { hasVerifiedOverride } from "../../shared/utils/verified-override";
import { calculateTotalAmounts, fetchCurrencyRates, fetchUYIRate } from "../utils/amount-calculator";

const REPAIR_ID = "missing-currency-usd";
const BATCH = 500;

export const repairFilter = {
  date: { $gte: MISSING_CURRENCY_IS_USD_SINCE },
  "awards.items": { $elemMatch: { "unit.value.currency": null, "unit.value.amount": { $nin: [0, null] } } },
};

async function main(): Promise<void> {
  const commit = process.argv.includes("--commit");
  process.env.MONGO_SOCKET_TIMEOUT_MS ??= String(15 * 60_000);
  await connectToDatabase();

  if (await DataRepairModel.exists({ _id: REPAIR_ID })) {
    console.log("[repair-missing-currency] already complete, nothing to do");
    return;
  }

  // Sin cotización en vivo el total saldría con la de respaldo. Se intenta en la corrida siguiente.
  const rates = await fetchCurrencyRates();
  const uyi = await fetchUYIRate();
  if (!rates || !uyi) throw new Error("no live exchange rates: not repairing with the fallback ones");

  // Driver nativo: Mongoose castearía `awards` entero para cambiar un campo.
  const releases = ReleaseModel.collection;
  const cursor = releases.find(repairFilter, {
    projection: { id: 1, date: 1, awards: 1, amount: 1, webFetchDate: 1 },
    noCursorTimeout: false,
  }).batchSize(BATCH);

  let repaired = 0;
  let lines = 0;
  let addedUyu = 0;
  let ops: AnyBulkWriteOperation<Document>[] = [];
  const flush = async () => {
    if (commit && ops.length) await releases.bulkWrite(ops as never, { ordered: false });
    ops = [];
  };

  for await (const release of cursor) {
    const filled = fillMissingCurrency(release.awards, release.date);
    if (!filled.length) continue;
    const previous = typeof release.amount?.primaryAmount === "number" ? release.amount.primaryAmount : null;
    const $set: Record<string, unknown> = { awards: release.awards };
    const $push = { currencyRepairs: { from: null, to: "USD", lines: filled, previousPrimaryAmount: previous, repairedAt: new Date() } };
    if (!hasVerifiedOverride(release)) {
      const amount = calculateTotalAmounts(release.awards, rates, uyi, { includeVersionInfo: true });
      $set.amount = amount;
      addedUyu += amount.primaryAmount - (previous ?? 0);
    }
    // Si el cargador la reescribió mientras tanto, ya completó la moneda: no se pisa.
    const filter = { _id: release._id, webFetchDate: release.webFetchDate ?? null };
    ops.push({ updateOne: { filter, update: { $set, $push } as never } });
    repaired++;
    lines += filled.length;
    if (ops.length >= BATCH) await flush();
  }
  await flush();

  console.log(`[repair-missing-currency] ${repaired} releases, ${lines} lines, +${Math.round(addedUyu / 1e6).toLocaleString("en")} M UYU${commit ? "" : " (DRY RUN)"}`);
  if (commit) {
    await DataRepairModel.replaceOne({ _id: REPAIR_ID }, { repaired, completedAt: new Date() }, { upsert: true });
  }
}

if (require.main === module) {
  main()
    .then(async () => {
      await disconnectFromDatabase();
      process.exit(0);
    })
    .catch(async (error) => {
      console.error("[repair-missing-currency] failed:", error);
      await disconnectFromDatabase().catch(() => {});
      process.exit(1);
    });
}
