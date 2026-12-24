/**
 * Fija cada URL al sitemap que la pidió.
 *
 * TRAMPA de `@nuxtjs/sitemap` 9. El sitemap `pages` lleva `includeAppSources`, y con i18n eso
 * activa el reparto por idioma: `pages` pasa a ser `es-UY-pages` y `en-pages`. En ese modo el
 * módulo etiqueta TODA URL sin dueño con su idioma (`es-UY`). Después descarta las URLs cuya
 * etiqueta no coincide con el nombre del sitemap. `buyers`, `products` y los demás salen vacíos,
 * con código 200 y sin ningún error. El 24-12-2026 el índice pasó de 31 archivos a 10.
 *
 * Una URL con `_sitemap` propio conserva su dueño. Los sitemaps por idioma quedan como están:
 * el módulo los reparte bien.
 */
const PER_LOCALE_SITEMAP = /-pages$/

interface SitemapEntry { loc: string, _sitemap?: string | false }

export function ownSitemapUrls<T extends string | SitemapEntry>(
  sitemapName: string,
  urls: T[],
): Array<T | SitemapEntry> {
  if (PER_LOCALE_SITEMAP.test(sitemapName)) return urls
  // Copia cada entrada: el módulo comparte la lista de la fuente entre sitemaps.
  return urls.map((url) => {
    const entry: SitemapEntry = typeof url === 'string' ? { loc: url } : { ...url }
    return entry._sitemap === undefined ? { ...entry, _sitemap: sitemapName } : entry
  })
}
