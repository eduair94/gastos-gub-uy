/**
 * What the State collects and spends in total, from the MEF, next to what this site can see.
 *
 * Two issues asked for it: #31 (public income) and #99 (which share of public spending the site
 * covers). The procurement feed answers neither. The Ministry of Economy publishes one workbook with
 * the cash result of the public sector, month by month since 1999.
 * `scripts/refresh-public-accounts.ts` turns it into `app/data/public-accounts.json`.
 *
 * Every amount is in MILLIONS of current pesos, as the source publishes it.
 *
 * THE UNIVERSE. The MEF consolidates the central government, BPS and seven public companies: AFE, ANP,
 * ANCAP, ANTEL, ANV, OSE and UTE. Departmental governments, the state banks, the insurance bank and a
 * few small bodies are outside. The site does have awards from those buyers, so a coverage ratio must
 * leave them out of the numerator too: see `BUYERS_OUTSIDE_MEF`.
 */

export interface PublicAccountsYear {
  year: number;
  /** Months with data. Below 12 the year is not comparable with the others. */
  months: number;
  /** Central government + BPS. */
  gc: {
    ingresos: number;
    dgi: number;
    bps: number;
    comercioExterior: number;
    aportesEmpresas: number;
    libreDisponibilidad: number;
    /** What is left of the total once the five sources above are taken out. */
    otrosIngresos: number;
    egresos: number;
    remuneraciones: number;
    pasividades: number;
    gastosNoPersonales: number;
    transferencias: number;
    inversiones: number;
    intereses: number;
    resultado: number;
  };
  /** The seven public companies, consolidated. */
  ep: {
    ingresos: number;
    remuneraciones: number;
    compras: number;
    intereses: number;
    inversiones: number;
  };
  /** Taxes collected by the DGI, gross. `devoluciones` is what the State returns with certificates. */
  dgi: {
    iva: number;
    imesi: number;
    irpf: number;
    iass: number;
    irnr: number;
    irae: number;
    patrimonio: number;
    otros: number;
    bruto: number;
    devoluciones: number;
  };
}

export interface PublicAccountsFile {
  source: {
    /** The MEF page that always links the current workbook. */
    page: string;
    /** The exact workbook these figures come from. */
    file: string;
    /** Last month with data, `YYYY-MM`. */
    lastMonth: string;
    /** Day the workbook was read, `YYYY-MM-DD`. */
    readAt: string;
  };
  years: PublicAccountsYear[];
}

/**
 * Buyers present in the procurement feed and absent from the MEF consolidation, besides the
 * nineteen departmental governments: BCU, BROU, BHU, BSE, Correo Uruguayo and Colonización.
 */
export const BUYERS_OUTSIDE_MEF: ReadonlySet<string> = new Set(["50-1", "51-1", "52-1", "53-1", "67-1", "70-1"]);

/** First year with a usable share: before it the feed prices so few awards that the ratio says nothing. */
export const COVERAGE_FIRST_YEAR = 2015;

/** Where the spending goes. `compras` is the only slice a purchasing record can show. */
export type SpendingSliceKey = "compras" | "pasividades" | "transferencias" | "remuneraciones" | "intereses";

export interface SpendingSlice {
  key: SpendingSliceKey;
  /** Millions of pesos. */
  amount: number;
  share: number;
}

export interface PublicSpendingSummary {
  /** Millions of pesos: central government + BPS + public companies. */
  total: number;
  /** Goods, services and works: the part a purchasing record can show. */
  purchasable: number;
  slices: SpendingSlice[];
}

/**
 * Total spending of the MEF universe, without counting money twice.
 *
 * The companies' taxes, BPS contributions and dividends are left out: they are payments from one pocket
 * of the State to another, and the central government spends them again.
 */
export function summarizeSpending(y: PublicAccountsYear): PublicSpendingSummary {
  const purchasable = y.gc.gastosNoPersonales + y.gc.inversiones + y.ep.compras + y.ep.inversiones;
  const amounts: Record<SpendingSliceKey, number> = {
    compras: purchasable,
    pasividades: y.gc.pasividades,
    transferencias: y.gc.transferencias,
    remuneraciones: y.gc.remuneraciones + y.ep.remuneraciones,
    intereses: y.gc.intereses + y.ep.intereses,
  };
  const total = Object.values(amounts).reduce((sum, v) => sum + v, 0);
  const slices = (Object.entries(amounts) as Array<[SpendingSliceKey, number]>)
    .map(([key, amount]) => ({ key, amount, share: amount / total }))
    .sort((a, b) => b.amount - a.amount);
  return { total, purchasable, slices };
}

export interface Coverage {
  year: number;
  /** Millions of pesos awarded on this site by buyers inside the MEF universe. */
  visible: number;
  ofPurchasable: number;
  ofTotal: number;
}

/** Share of the year's spending that this site shows, or null when the ratio would mislead. */
export function coverageOf(y: PublicAccountsYear, visibleUyu: number | null | undefined): Coverage | null {
  if (y.year < COVERAGE_FIRST_YEAR || y.months < 12 || !visibleUyu || visibleUyu <= 0) {
    return null;
  }
  const { total, purchasable } = summarizeSpending(y);
  const visible = visibleUyu / 1e6;
  return { year: y.year, visible, ofPurchasable: visible / purchasable, ofTotal: visible / total };
}
