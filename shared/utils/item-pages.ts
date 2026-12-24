/**
 * Las páginas siguientes de ítems de una ficha de comprasestatales.gub.uy, que muestra 100 por página.
 *
 * TRAMPA. El link que publica la ficha (`/consultas/items/page/2/id/X`) sólo sirve dentro de una
 * sesión: sin su cookie redirige a la portada del buscador, con 200. `/consultas/detalle/page/2/id/X`
 * entrega la misma página sin sesión. Medido el 24-12-2026 con i475699, de 321 renglones.
 */
export function itemPageUrls(html: string): string[] {
  const block = /<div id="pagination">([\s\S]*?)<\/div>/i.exec(html)?.[1] ?? "";
  const pages = [...block.matchAll(/href="\/consultas\/(?:items|detalle)\/page\/(\d+)\/id\/([a-z]?\d+)"/gi)];
  const urls = pages
    .filter(([, page]) => page !== "1")
    .map(([, page, id]) => `https://www.comprasestatales.gub.uy/consultas/detalle/page/${page}/id/${id}`);
  return [...new Set(urls)];
}
