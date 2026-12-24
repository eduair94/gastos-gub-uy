#!/usr/bin/env tsx
/**
 * Regenerates app/data/public-accounts.json from the MEF workbook "Resultados Sector Público".
 *
 *   npm run refresh-public-accounts              # finds the current workbook on the MEF page
 *   npm run refresh-public-accounts -- file.xlsx # reads a downloaded copy
 *
 * The MEF publishes a new workbook at the end of every month, under a new URL. The JSON is committed,
 * so every published figure has a diff and the site never depends on gub.uy to answer a request.
 *
 * Rows are found by LABEL, never by number, and the parts must add up to the published totals. A
 * workbook with another layout aborts and leaves the JSON as it was.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import type { PublicAccountsFile, PublicAccountsYear } from "../shared/public-accounts";

// exceljs is a dependency of the dashboard, not of the root package.
const ExcelJS = createRequire(resolve(__dirname, "../app/package.json"))("exceljs");

const PAGE = "https://www.gub.uy/ministerio-economia-finanzas/datos-y-estadisticas/estadisticas/informacion-resultados-del-sector-publico";
const OUT = resolve(__dirname, "../app/data/public-accounts.json");
/** gub.uy answers 403 to clients that do not look like a browser. */
const HEADERS = { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Safari/537.36" };
const HEADER_ROW = 4;

async function get(url: string): Promise<Response> {
  const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`${url} -> HTTP ${res.status}`);
  return res;
}

async function findWorkbookUrl(): Promise<string> {
  const html = await (await get(PAGE)).text();
  const href = html.match(/href=["']([^"']*Resultados[^"']*\.xlsx)["']/i)?.[1];
  if (!href) throw new Error(`No "Resultados … .xlsx" link on ${PAGE}`);
  return new URL(href, PAGE).href;
}

/** A sheet as "yearly sum of the row with this label", in millions of pesos. */
class YearlySheet {
  private readonly columns = new Map<number, number[]>();
  private readonly labels: string[] = [];

  constructor(private readonly sheet: any) {
    sheet.getRow(HEADER_ROW).eachCell((cell: any, column: number) => {
      const date = cell.value instanceof Date ? cell.value : cell.value?.result;
      if (!(date instanceof Date)) return;
      const year = date.getUTCFullYear();
      this.columns.set(year, [...(this.columns.get(year) ?? []), column]);
    });
    sheet.eachRow({ includeEmpty: true }, (row: any, n: number) => (this.labels[n] = String(row.getCell(1).text ?? "").trim()));
  }

  private value(row: number, column: number): number | null {
    const raw = this.sheet.getRow(row).getCell(column).value;
    const value = raw !== null && typeof raw === "object" && "result" in raw ? raw.result : raw;
    return typeof value === "number" && Number.isFinite(value) ? value : null;
  }

  private rowOf(label: RegExp): number {
    const row = this.labels.findIndex((text) => text !== undefined && label.test(text));
    if (row < 0) throw new Error(`Sheet "${this.sheet.name}": no row matches ${label}`);
    return row;
  }

  years(): number[] {
    return [...this.columns.keys()].sort((a, b) => a - b);
  }

  /** Months of `year` with a figure in the row `label`. */
  months(year: number, label: RegExp): number {
    const row = this.rowOf(label);
    return this.columns.get(year)!.filter((column) => this.value(row, column) !== null).length;
  }

  sum(year: number, label: RegExp): number {
    const row = this.rowOf(label);
    return Math.round(this.columns.get(year)!.reduce((total, column) => total + (this.value(row, column) ?? 0), 0));
  }
}

/** The published total must equal the sum of its parts. The slack only absorbs rounding. */
function assertAddsUp(what: string, total: number, parts: number[]): void {
  const sum = parts.reduce((a, b) => a + b, 0);
  if (Math.abs(total - sum) > 20) {
    throw new Error(`${what}: the parts add up to ${sum} and the source says ${total}`);
  }
}

function readYear(year: number, gc: YearlySheet, ep: YearlySheet, dgi: YearlySheet): PublicAccountsYear {
  const g = (label: RegExp): number => gc.sum(year, label);
  const e = (label: RegExp): number => ep.sum(year, label);
  const d = (label: RegExp): number => dgi.sum(year, label);

  const income = {
    dgi: g(/^D\.G\.I\.$/),
    bps: g(/^Ingresos BPS - Recaudación Neta/),
    comercioExterior: g(/^Comercio Exterior$/),
    aportesEmpresas: g(/^Aportes de Emp\. Pcas\.$/),
    libreDisponibilidad: g(/^Recursos Libre Disponibilidad$/),
  };
  const spending = {
    remuneraciones: g(/^Remuneraciones$/),
    pasividades: g(/^Pasividades$/),
    gastosNoPersonales: g(/^Gastos No Personales$/),
    transferencias: g(/^Transferencias$/),
    inversiones: g(/^Inversiones$/),
    intereses: g(/^Intereses de Deuda Pública$/),
  };
  const taxes = {
    iva: d(/^I\.V\.A$/),
    imesi: d(/^IMESI$/),
    irpf: d(/^IRPF$/),
    iass: d(/^IASS$/),
    irnr: d(/^IRNR$/),
    irae: d(/^IRIC\/IRAE/),
    patrimonio: d(/^PATRIMONIO$/),
  };
  const sum = (o: Record<string, number>): number => Object.values(o).reduce((a, b) => a + b, 0);
  const ingresos = g(/^INGRESOS TOTALES GC-BPS$/);
  const egresos = g(/^EGRESOS TOTALES GC-BPS$/);
  const resultado = g(/^RESULTADO GC-BPS$/);
  const bruto = d(/^TOTAL BRUTO$/);

  assertAddsUp(`${year} income`, ingresos, [
    ...Object.values(income),
    ...[/^Loterías$/, /^Venta de energía$/, /^TGN\/otros$/, /^FIMTOP$/, /^IRP$/].map(g),
  ]);
  // "Otros Egresos" is a memo line: the MEF does not add it to the total.
  assertAddsUp(`${year} spending`, egresos, Object.values(spending));
  assertAddsUp(`${year} result`, resultado, [ingresos, -egresos]);

  return {
    year,
    months: gc.months(year, /^INGRESOS TOTALES GC-BPS$/),
    gc: { ingresos, ...income, otrosIngresos: ingresos - sum(income), egresos, ...spending, resultado },
    ep: {
      ingresos: e(/^INGRESOS$/),
      remuneraciones: e(/^Remuneraciones$/),
      compras: e(/^Compras de bienes y servicios$/),
      intereses: e(/^Intereses$/),
      inversiones: e(/^Inversiones$/),
    },
    dgi: { ...taxes, otros: bruto - sum(taxes), bruto, devoluciones: d(/^\(-\) DOCUMENTOS$/) },
  };
}

async function main(): Promise<void> {
  const local = process.argv[2];
  const file = await findWorkbookUrl();
  const bytes = local ? readFileSync(local) : Buffer.from(await (await get(file)).arrayBuffer());

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(bytes);
  const sheet = (name: string): YearlySheet => {
    const found = workbook.getWorksheet(name);
    if (!found) throw new Error(`The workbook has no sheet "${name}"`);
    return new YearlySheet(found);
  };
  const gc = sheet("Gobierno Central - BPS");
  const ep = sheet("Empresas Públicas Consolidado");
  const dgi = sheet("DGI");

  const years = gc
    .years()
    .map((year) => readYear(year, gc, ep, dgi))
    .filter((y) => y.months > 0);
  const last = years[years.length - 1]!;

  const out: PublicAccountsFile = {
    source: {
      page: PAGE,
      file,
      lastMonth: `${last.year}-${String(last.months).padStart(2, "0")}`,
      readAt: new Date().toISOString().slice(0, 10),
    },
    years,
  };
  writeFileSync(OUT, `${JSON.stringify(out, null, 2)}\n`);
  console.log(`${years.length} years, ${years[0]!.year}..${out.source.lastMonth} -> ${OUT}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
