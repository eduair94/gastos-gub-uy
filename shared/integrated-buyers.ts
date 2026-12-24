/** El primer día que falta en el feed: el archivo anual de enero de 2026 llega hasta 2025. */
export const PORTAL_FIRST_DAY = "2026-01-01";

/**
 * Desde qué día está completa la incorporación: el primero de la racha sin huecos que termina en el
 * día más nuevo. `null` si todavía no hay ninguno.
 */
export function portalCoveredFrom(syncedDays: string[]): string | null {
  const days = [...syncedDays].sort().reverse();
  let from = days[0] ?? null;
  for (const day of days.slice(1)) {
    const previous = new Date(new Date(from!).getTime() - 86_400_000).toISOString().slice(0, 10);
    if (day !== previous) break;
    from = day;
  }
  return from;
}

/**
 * Los organismos que cargan compras en Compras Estatales por integración.
 *
 * Esas compras tienen un id que empieza con «i» y el feed OCDS mensual no las publica. Salen sólo en
 * el archivo anual, en enero del año siguiente. El 24-12-2026 el corpus no tenía ninguna de 2026: en
 * 2025 habían sido 30.432 fichas. Desde entonces las trae `src/jobs/sync-portal-releases.ts` desde
 * el portal.
 *
 * La clave es el nombre de la unidad ejecutora como lo escribe el portal, después de la barra.
 */
export const isIntegratedCompra = (compraId: string): boolean => /^i\d+$/.test(compraId);

export const INTEGRATED_BUYERS: Record<string, string> = {
  "Intendencia de Montevideo": "98-1",
  "Intendencia de Canelones": "81-1",
  "Banco de la República del Uruguay": "51-1",
  "Banco de Seguros del Estado": "53-1",
  "Administración Nacional de Combustible, Alcohol y Portland": "60-1",
  "Administración Nacional de Usinas y Trasmisiones Eléctricas": "61-1",
  "Administración Nacional de Puertos": "64-1",
  "Administración Nacional de Telecomunicaciones": "65-1",
  "Administración de las Obras Sanitarias del Estado": "66-1",
};

/** Los que pierden una parte relevante de sus compras. UTE integró una sola en 2025. */
export const losesPurchasesInFeed = (buyerId: string): boolean =>
  buyerId !== "61-1" && Object.values(INTEGRATED_BUYERS).includes(buyerId);
