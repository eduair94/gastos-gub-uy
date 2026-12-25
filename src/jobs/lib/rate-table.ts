import { ExchangeRateModel } from "../../../shared/models";
import type { RateTable } from "../../../shared/utils/real-value";

/** Same shape app/server/utils/rates.ts builds, loaded once for the run. */
export async function loadRateTable(): Promise<RateTable> {
  const rows = await ExchangeRateModel.find({}, { month: 1, usd: 1, eur: 1, ui: 1 }).lean();
  const byMonth: RateTable["byMonth"] = {};
  let latestUi: number | null = null;
  let latestUiMonth = "";
  for (const r of rows as Array<{ month: string; usd?: number; eur?: number; ui?: number }>) {
    // exactOptionalPropertyTypes: MonthRate's fields are optional (not `| undefined`),
    // so only set a key when the value is an actual number — never assign `undefined`.
    const rate: RateTable["byMonth"][string] = {};
    if (typeof r.usd === "number") rate.usd = r.usd;
    if (typeof r.eur === "number") rate.eur = r.eur;
    if (typeof r.ui === "number") rate.ui = r.ui;
    byMonth[r.month] = rate;
    if (typeof r.ui === "number" && r.ui > 0 && r.month > latestUiMonth) {
      latestUiMonth = r.month;
      latestUi = r.ui;
    }
  }
  return { byMonth, latestUi };
}
