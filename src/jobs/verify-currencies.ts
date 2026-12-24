#!/usr/bin/env tsx

/**
 * Confirma con la ficha oficial la moneda que el feed no distingue.
 *
 * DOS CASOS. El feed publica la Unidad Reajustable y la Indexada con el mismo código, `UYI`: una UR vale
 * unas 290 UI. Y deja sin moneda todo lo que no conoce. Los cargadores completan ese hueco con USD
 * (shared/utils/feed-currency.ts), que acierta casi siempre. Medido el 24-12-2026 sobre las 784
 * compras completadas de mayor monto: siete (0,9 %) tenían otra moneda. Un stand de 9.900.000 guaraníes
 * figuraba por 409 millones de pesos.
 *
 * QUÉ ESCRIBE. La moneda de la ficha en cada renglón en `UYI` o `USD` cuyo precio está allí en otra. Una
 * sigla sin cotización deja el renglón sin moneda. Cada cambio queda en `currencyRepairs`, con el total
 * anterior.
 *
 * COSTO. Lee una ficha por segundo, de mayor a menor monto. `currencyCheckedAt` evita repetir. El
 * cargador borra esa marca cuando reescribe la compra. Una ficha que no contesta queda para otra noche.
 *
 * Usage:
 *   npx tsx src/jobs/verify-currencies.ts --limit=1500 [--commit]
 */
import { connectToDatabase, disconnectFromDatabase } from "../../shared/connection/database";
import { ReleaseModel } from "../../shared/models";
import type { IAward, ICurrencyRepair } from "../../shared/types/database";
import { compraIdFromOcid } from "../../shared/utils/ocid";
import { hasVerifiedOverride } from "../../shared/utils/verified-override";
import { calculateTotalAmounts, fetchCurrencyRates, fetchUYIRate } from "../utils/amount-calculator";
import { portalPrices } from "./portal/parse-release";
import { PortalReader } from "./portal/reader";

/** Las dos que el feed o el cargador pueden haber puesto mal. */
const DOUBTFUL = new Set(["UYI", "USD"]);

type LineChange = Pick<ICurrencyRepair, "from" | "to" | "lines">;

/** La ficha redondea a dos decimales y publica los ajustes sin signo. */
const priceKey = (amount: number): string => Math.abs(amount).toFixed(2);

/** Pasa cada renglón dudoso a la moneda de la ficha. Devuelve los cambios, uno por par de monedas. */
export function applyOfficialCurrencies(awards: IAward[], prices: ReturnType<typeof portalPrices>): LineChange[] {
  const official = new Map<string, Set<string | null>>();
  for (const { amount, currency } of prices) {
    const key = priceKey(amount);
    official.set(key, (official.get(key) ?? new Set()).add(currency));
  }

  const changes = new Map<string, LineChange>();
  for (const [a, award] of awards.entries()) {
    for (const [i, item] of (award.items ?? []).entries()) {
      const value = item.unit?.value;
      if (!value?.amount || !DOUBTFUL.has(String(value.currency))) continue;
      const found = official.get(priceKey(value.amount));
      // Un mismo precio en dos monedas no se puede atribuir.
      if (found?.size !== 1) continue;
      const [to = null] = found;
      const from = value.currency!;
      if (to === from) continue;
      (value as { currency: string | null }).currency = to;
      const change = changes.get(`${from}>${to}`) ?? { from, to, lines: [] };
      change.lines.push(`${a}.${i}`);
      changes.set(`${from}>${to}`, change);
    }
  }
  return [...changes.values()];
}

export const pendingFilter = {
  currencyCheckedAt: null,
  $or: [{ "amount.currencies": "UYI" }, { currencyInferred: true }, { "currencyRepairs.0": { $exists: true } }],
};

async function main(): Promise<void> {
  const commit = process.argv.includes("--commit");
  const limit = Number(process.argv.find((a) => a.startsWith("--limit="))?.slice(8) ?? 1500);
  process.env.MONGO_SOCKET_TIMEOUT_MS ??= String(5 * 60_000);
  await connectToDatabase();

  const rates = await fetchCurrencyRates();
  const uyi = await fetchUYIRate();
  if (!rates?.rates.UYR || !uyi) throw new Error("no live exchange rates: not recomputing with the fallback ones");

  const releases = ReleaseModel.collection;
  const ids = await releases.find(pendingFilter, { projection: { _id: 1 } })
    .sort({ "amount.primaryAmount": -1 }).limit(limit).toArray();

  const reader = new PortalReader();
  let fixed = 0;
  let unread = 0;
  for (const { _id } of ids) {
    const release = await releases.findOne({ _id }, { projection: { id: 1, ocid: 1, awards: 1, amount: 1, webFetchDate: 1 } });
    const compraId = release && compraIdFromOcid(release.ocid);
    if (!compraId) continue;
    const { pages, notFound } = await reader.award(compraId);
    if (!pages && !notFound) {
      unread++;
      continue;
    }

    const changes = pages ? applyOfficialCurrencies(release.awards ?? [], portalPrices(pages)) : [];
    const $set: Record<string, unknown> = { currencyCheckedAt: new Date() };
    const update: Record<string, unknown> = { $set };
    if (changes.length) {
      fixed++;
      const previousPrimaryAmount = release.amount?.primaryAmount ?? null;
      const repairedAt = new Date();
      update.$push = { currencyRepairs: { $each: changes.map((c) => ({ ...c, previousPrimaryAmount, repairedAt })) } };
      $set.awards = release.awards;
      if (!hasVerifiedOverride(release)) {
        const amount = calculateTotalAmounts(release.awards, rates, uyi, { includeVersionInfo: true });
        $set.amount = amount;
        const currencies = changes.map((c) => `${c.from}>${c.to ?? "?"}`).join(" ");
        console.log(`[verify-currencies] ${release.id} ${currencies}: ${Math.round(previousPrimaryAmount ?? 0)} -> ${Math.round(amount.primaryAmount)} UYU`);
      }
    }
    // Si el cargador la reescribió mientras tanto, esa versión se lee en la corrida siguiente.
    if (commit) await releases.updateOne({ _id, webFetchDate: release.webFetchDate ?? null }, update);
  }
  console.log(`[verify-currencies] ${ids.length} checked, ${fixed} in another currency, ${unread} unread${commit ? "" : " (DRY RUN)"}`);
}

if (require.main === module) {
  main()
    .then(async () => {
      await disconnectFromDatabase();
      process.exit(0);
    })
    .catch(async (error) => {
      console.error("[verify-currencies] failed:", error);
      await disconnectFromDatabase().catch(() => {});
      process.exit(1);
    });
}
