/**
 * The largest amount one release can plausibly carry, in UYU.
 *
 * No real Uruguayan purchase reaches 50.000 millones de pesos (about USD 1.25
 * billion). A release above it is a load error at the source: most often a
 * line total typed as the unit price and then multiplied by the quantity
 * (adjudicacion-1154329: 850.000 "units" of fence repair at $ 461.611 each).
 * The official comprasestatales page usually shows the same wrong figure, so
 * it cannot be corrected against that page.
 *
 * The aggregate jobs use the same value: src/jobs/analytics-pipeline.ts
 * (ANALYTICS_MAX_RELEASE_UYU), src/jobs/refresh-spending-trend.ts and the
 * intendencias / organism rollups. Keep them in step.
 */
export const MAX_PLAUSIBLE_RELEASE_UYU = 50_000_000_000;

/** True when a UYU amount is above the plausibility ceiling. */
export function isImplausibleReleaseAmount(amountUyu: number | null | undefined): boolean {
  return typeof amountUyu === "number" && Number.isFinite(amountUyu) && amountUyu >= MAX_PLAUSIBLE_RELEASE_UYU;
}
