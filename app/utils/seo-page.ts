/**
 * Qué hace un buscador con `?page=n`.
 *
 * Las páginas 2..N de un listado son contenido propio y llevan su canónica. Fuera de ese rango no
 * hay contenido: `/contracts?page=99999` y `/about?page=7` respondían 200, indexables y con canónica
 * propia. Eso le da a Google un espacio infinito de páginas vacías.
 *
 * `pages` es lo que declara la página:
 * - `undefined`: no pagina. El `?page=` no cuenta.
 * - `null`: pagina, pero el total no llegó. Una falla pasajera no saca una página del índice.
 * - un número: el total de páginas.
 */
export function seoPage(queryPage: unknown, pages: number | null | undefined): { suffix: string, beyond: boolean } {
  const page = Number(queryPage)
  if (pages === undefined || !Number.isInteger(page) || page <= 1) return { suffix: '', beyond: false }
  return { suffix: `?page=${page}`, beyond: pages !== null && page > pages }
}

/**
 * El número de página de un `?page=`. Todo lo que no es un entero positivo es la página 1.
 * Cada listado lo leía con `Number()`: `?page=-3` mostraba «Página -3» y `?page=abc`, «Página —».
 */
export function pageFromQuery(queryPage: unknown): number {
  const page = Number(queryPage)
  return Number.isSafeInteger(page) && page > 0 ? page : 1
}
