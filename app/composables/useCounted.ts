/**
 * Escribe un número con su sustantivo en singular o plural: «1 contrato», «340 contratos».
 *
 * CUIDADO: no escribas `{n} contratos` en un mensaje. 13.656 proveedores tienen una sola
 * adjudicación (24-12-2026) y sus fichas decían «1 adjudicaciones entre 2026 y 2026».
 * Las unidades viven en `common.counted`, con dos ramas cada una.
 */
export function useCounted() {
  const { t } = useI18n()

  const counted = (unit: string, n?: number | null): string =>
    t(`common.counted.${unit}`, { n: formatNumber(n ?? 0) }, n ?? 0)

  /** «entre 2002 y 2026», o «en 2026» si el período es un solo año. */
  const countedPeriod = (first: number, last: number): string =>
    first === last
      ? t('common.counted.inYear', { year: first })
      : t('common.counted.between', { first, last })

  return { counted, countedPeriod }
}
