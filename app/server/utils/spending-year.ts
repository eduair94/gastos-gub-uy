import type { ISpendingTrendYear } from '../../../shared/models/spending_trend'

/**
 * Un año en curso con pocas compras no responde «cuánto gastó el Estado». El 1 de enero tendría
 * una página indexable con las compras de un día.
 */
const MIN_PURCHASES_TO_INDEX = 1000

export function isIndexableYear(y: Pick<ISpendingTrendYear, 'bridge' | 'partial' | 'releases'>): boolean {
  return !!y.bridge && (!y.partial || y.releases >= MIN_PURCHASES_TO_INDEX)
}

/**
 * Un documento de `spending_trend` como lo leen las páginas.
 *
 * Un año parcial sale SIN comparación con el anterior. Hasta el 25-12-2026 la página de 2026 abría con
 * «una caída de 26,6 % frente a 2025» y recién al final aclaraba que el año no era comparable. Ese texto
 * era también la descripción que mostraba Google.
 */
export function spendingYearView(y: ISpendingTrendYear) {
  const partial = !!y.partial
  return {
    year: y.year,
    partial,
    missingBuyers: y.missingBuyers ?? [],
    nominalUyu: y.nominalUyu,
    realUyu: y.realUyu,
    usd: y.usd,
    rawNominalUyu: y.rawNominalUyu,
    releases: y.releases,
    buyers: y.buyers,
    suppliers: y.suppliers,
    uiAvg: y.uiAvg ?? null,
    usdAvg: y.usdAvg ?? null,
    gdpNominalUyu: y.gdpNominalUyu ?? null,
    pctOfGdp: y.pctOfGdp ?? null,
    centralGovExpenseUyu: y.centralGovExpenseUyu ?? null,
    pctOfCentralGovExpense: y.pctOfCentralGovExpense ?? null,
    population: y.population ?? null,
    realPerCapita: y.realPerCapita ?? null,
    usdPerCapita: y.usdPerCapita ?? null,
    exclusions: y.exclusions ?? [],
    excludedCount: y.excludedCount ?? 0,
    excludedNominalUyu: y.excludedNominalUyu ?? 0,
    unconvertibleCount: y.unconvertibleCount ?? 0,
    bridge: partial ? null : y.bridge ?? null,
    priceQuantity: partial ? null : y.priceQuantity ?? null,
    topBuyers: partial ? [] : y.topBuyers ?? [],
    topCategories: partial ? [] : y.topCategories ?? [],
    events: (y.events ?? []).map(e => ({ ...e, share: partial ? null : e.share })),
    narrativeEs: partial ? '' : y.narrativeEs ?? '',
    narrativeEn: partial ? '' : y.narrativeEn ?? '',
    narrativeSource: y.narrativeSource ?? 'template',
  }
}
