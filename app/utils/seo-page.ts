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
 * La dirección canónica de una ruta: sin barras repetidas ni barra final.
 *
 * La portada en inglés declaraba `/en/`, y el sitemap y los hreflang dicen `/en`. Sólo la raíz del
 * sitio conserva su barra.
 */
export function canonicalUrl(siteUrl: string, path: string): string {
  const clean = path.replace(/\/{2,}/g, '/')
  return `${siteUrl.replace(/\/+$/, '')}${clean.length > 1 ? clean.replace(/\/$/, '') : clean}`
}
