/**
 * The largest amount one release can plausibly carry, in UYU.
 *
 * One real purchase reaches 50.000 millones de pesos (about USD 1.25 billion):
 * the Ferrocarril Central, see LONG_TERM_TOTALS. Any other release above it is
 * a load error at the source: most often a line total typed as the unit price and then multiplied by the quantity
 * (adjudicacion-1154329: 850.000 "units" of fence repair at $ 461.611 each).
 * The official comprasestatales page usually shows the same wrong figure, so
 * it cannot be corrected against that page.
 *
 * The aggregate jobs use the same value: src/jobs/analytics-pipeline.ts
 * (ANALYTICS_MAX_RELEASE_UYU), src/jobs/refresh-spending-trend.ts and the
 * intendencias / organism rollups. Keep them in step.
 */
export const MAX_PLAUSIBLE_RELEASE_UYU = 50_000_000_000;

/**
 * Contratos reales por encima del techo: el registro suma los pagos de muchos años. Los totales del sitio
 * también los dejan afuera, porque no son gasto de un año. La ficha lo explica en vez de llamarlos error.
 *
 * `adjudicacion-621230`, Ferrocarril Central: 36 cuotas de 2.824 millones cubren los 18 años del contrato.
 * Son unos USD 151 millones por año al cambio de 2019. El Órgano de Control del MEF informa un pago máximo
 * de USD 424.885 por día, unos USD 155 millones por año.
 */
const LONG_TERM_TOTALS = new Set(["adjudicacion-621230"]);

export function isLongTermTotal(releaseId: string | null | undefined): boolean {
  return LONG_TERM_TOTALS.has(releaseId ?? "");
}

/** True when a UYU amount is above the plausibility ceiling. */
export function isImplausibleReleaseAmount(amountUyu: number | null | undefined): boolean {
  return typeof amountUyu === "number" && Number.isFinite(amountUyu) && amountUyu >= MAX_PLAUSIBLE_RELEASE_UYU;
}
