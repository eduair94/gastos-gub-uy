/** Desde ~60-65 caracteres Google corta el título en los resultados. */
export const TITLE_MAX = 65

/**
 * El título de la página con la marca detrás, sólo si entra entero.
 *
 * El sufijo mide 28 caracteres. El 24-12-2026, 55 de las 74 páginas fijas pasaban de 65: Google
 * mostraba «Proveedores del Estado sancionados por Defensa del…» y cortaba el final. Un título que
 * ya nombra la marca no la repite.
 */
export function titleWithBrand(title: string, brand: string, { always = false }: { always?: boolean | undefined } = {}): string {
  if (title.includes(brand)) return title
  const full = `${title} · ${brand}`
  return always || full.length <= TITLE_MAX ? full : title
}
