/**
 * Public accounts of the MEF (issues #31 and #99): the committed file and the coverage arithmetic.
 *
 *   npx tsx tests/unit/test-public-accounts.ts
 */
import file from "../../app/data/public-accounts.json";
import { COVERAGE_FIRST_YEAR, coverageOf, PublicAccountsFile, summarizeSpending } from "../../shared/public-accounts";

let failed = 0;
function check(name: string, condition: boolean, detail: unknown = ""): void {
  if (!condition) failed++;
  (condition ? console.log : console.error)(`  ${condition ? "✓" : "✗"} ${name}${condition ? "" : ` -> ${detail}`}`);
}
const near = (a: number, b: number, slack: number): boolean => Math.abs(a - b) <= slack;

const { source, years } = file as PublicAccountsFile;
const y2025 = years.find((y) => y.year === 2025)!;

console.log("🧪 public accounts");
check("years are contiguous from 1999", years.every((y, i) => y.year === 1999 + i), years.map((y) => y.year));
check("only the last year may be partial", years.slice(0, -1).every((y) => y.months === 12));
check("the source names its month", /^\d{4}-\d{2}$/.test(source.lastMonth), source.lastMonth);
check("both links go to gub.uy", [source.page, source.file].every((u) => u.startsWith("https://www.gub.uy/")));

// Anchors read by hand in the workbook of October 2026.
check("2025 income = 963.213 M", y2025.gc.ingresos === 963213, y2025.gc.ingresos);
check("2025 spending = 1.092.983 M", y2025.gc.egresos === 1092983, y2025.gc.egresos);
check("2025 result = -129.770 M", y2025.gc.resultado === -129770, y2025.gc.resultado);

for (const y of years) {
  const income = y.gc.dgi + y.gc.bps + y.gc.comercioExterior + y.gc.aportesEmpresas + y.gc.libreDisponibilidad + y.gc.otrosIngresos;
  if (!near(income, y.gc.ingresos, 1)) check(`${y.year}: the income sources add up`, false, income - y.gc.ingresos);
  const { slices } = summarizeSpending(y);
  const share = slices.reduce((s, x) => s + x.share, 0);
  if (!near(share, 1, 1e-9)) check(`${y.year}: the slices add up to 100%`, false, share);
  if (slices.some((s) => s.amount < 0)) check(`${y.year}: no negative slice`, false);
}

const s = summarizeSpending(y2025);
check("2025: purchasable = GNP + both investments + company purchases", s.purchasable === 135444 + 51404 + 156606 + 21752, s.purchasable);
check("2025: company taxes are not counted twice", s.total < y2025.gc.egresos + y2025.ep.ingresos, s.total);

const c = coverageOf(y2025, 162.2e9)!;
check("2025: 162.200 M visible is 44% of the purchasable part", near(c.ofPurchasable, 0.444, 0.001), c.ofPurchasable);
check("2025: and 12% of the total", near(c.ofTotal, 0.1247, 0.001), c.ofTotal);
check("no share for a partial year", coverageOf({ ...y2025, months: 10 }, 1e11) === null);
check("no share before the feed is usable", coverageOf({ ...y2025, year: COVERAGE_FIRST_YEAR - 1 }, 1e11) === null);
check("no share without site data", coverageOf(y2025, undefined) === null && coverageOf(y2025, 0) === null);

process.exit(failed ? 1 : 0);
