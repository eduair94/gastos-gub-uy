/**
 * Lee las páginas de convenios marco de Compras Estatales. Puro: no pide nada y no escribe nada.
 *
 * El feed OCDS tiene estas compras y no tiene su vigencia. La fecha está sólo en la ficha web.
 */
import * as cheerio from "cheerio";
import type { IFrameworkAgreement } from "../../../shared/models/framework_agreement";

export const PORTAL = "https://www.comprasestatales.gub.uy";

/**
 * Las adjudicaciones de convenios marco, de a diez por página.
 *
 * TRAMPA. El paginador del portal enlaza a `/index/page/N`, que sin cookie de sesión ignora los filtros.
 */
export function agreementListUrl(page: number): string {
  const filters = "tipo-pub/ADJ/tipo-compra/CM/tipo-doc/R/filtro-cat/CAT/orden/ORD_MOD/tipo-orden/DESC";
  return `${PORTAL}/consultas/buscar/page/${page}/${filters}`;
}

export const agreementUrl = (compraId: string): string => `${PORTAL}/consultas/detalle/id/${compraId}`;

const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();

/** Lanza si la página no dice cuántos resultados hay: un sitio rediseñado no es «no hay convenios». */
export function parseAgreementList(html: string): { total: number; compraIds: string[] } {
  const $ = cheerio.load(html);
  const total = /Se encontraron\s+(\d+)\s+resultado/i.exec(oneLine($("body").text()))?.[1];
  if (!total) throw new Error("la lista de convenios marco no dice cuántos resultados hay");
  const ids = $("a[href*='/consultas/detalle/id/']").toArray()
    .flatMap((a) => /\/detalle\/id\/(\d+)/.exec($(a).attr("href") ?? "")?.[1] ?? []);
  return { total: Number(total), compraIds: [...new Set(ids)] };
}

/** «11/12/2027» → 2027-12-11T00:00Z. */
function day(text: string | undefined): Date | undefined {
  const m = /(\d{2})\/(\d{2})\/(\d{4})/.exec(text ?? "");
  if (!m) return undefined;
  const date = new Date(`${m[3]}-${m[2]}-${m[1]}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

/** Una dirección del propio portal, o `undefined`. */
function ownUrl(href: string | undefined): string | undefined {
  if (!href || !URL.canParse(href, PORTAL)) return undefined;
  const url = new URL(href, PORTAL);
  return url.origin === PORTAL ? url.toString() : undefined;
}

/**
 * La ficha de una adjudicación. `null` si no tiene vigencia: se declaró sin efecto o desierta.
 *
 * Lanza si no se reconoce la ficha o si una compra adjudicada no trae la fecha.
 */
export function parseAgreement(html: string, compraId: string, now: Date): IFrameworkAgreement | null {
  const $ = cheerio.load(html);
  const details = new Map<string, string>();
  for (const list of $("ul.buy-detail-list").toArray()) {
    const [label, value] = $(list).children("li").toArray().map((li) => oneLine($(li).text()));
    if (label?.endsWith(":") && value) details.set(label.slice(0, -1), value);
  }
  // «Convenio Marco 2/2024 UACM - ARCE»: la primera parte es el número y el resto, el organismo.
  const heading = $("h1, h2, h3").toArray().map((h) => /^Convenio Marco (\d+\/\d{4})\s*[|-]?\s*(.*)$/i.exec(oneLine($(h).text()))).find(Boolean);
  // El portal guarda «¿» donde el organismo escribió un guion largo.
  const object = oneLine($("p.buy-object").first().text()).replace(/ ¿ /g, " - ");
  const resolution = details.get("Resolución");
  if (!heading || !object || !resolution) throw new Error(`la ficha ${compraId} no tiene la forma de un convenio marco`);

  const validUntil = day(details.get("Fecha Vigencia"));
  if (!validUntil) {
    if (/^adjudicada/i.test(resolution)) throw new Error(`la ficha ${compraId} está adjudicada y no trae la vigencia`);
    return null;
  }

  const extensions = $("a[href*='id_ajuste_adj']").toArray()
    .filter((a) => /pr[oó]rroga/i.test($(a).text()))
    .flatMap((a) => {
      const publishedAt = day($(a).closest("tr").text());
      const url = ownUrl($(a).attr("href"));
      return publishedAt && url ? [{ publishedAt, url }] : [];
    })
    .sort((a, b) => b.publishedAt.getTime() - a.publishedAt.getTime());
  const participants = $("table").filter((_, table) => /proveedores participantes/i.test($(table).find("caption").text()))
    .first().find("tbody tr").length;

  return {
    compraId,
    number: heading[1]!,
    buyer: heading[2]!,
    object,
    validUntil,
    resolvedAt: day(details.get("Fecha Resolución")),
    extensions,
    participants,
    storeUrl: ownUrl($("a[href*='/tienda/results.php']").first().attr("href")),
    checkedAt: now,
  };
}
