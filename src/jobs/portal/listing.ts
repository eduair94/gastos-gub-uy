/**
 * Las listas RSS del buscador de comprasestatales.gub.uy.
 *
 * Son la única lista completa de lo publicado. El feed OCDS mensual omite las compras que ocho
 * organismos cargan por integración: su id empieza con «i» (ver shared/integrated-buyers.ts).
 */
import { load } from "cheerio";
import { sourceClock } from "../../../shared/utils/deadline";

const RSS = "https://www.comprasestatales.gub.uy/consultas/rss";

export interface PortalListing {
  /** El id de la compra en el portal, p. ej. `i509845`. */
  compraId: string;
  /** El título tal cual: «Compra Directa D202939/2026 - Inciso | Unidad ejecutora». */
  title: string;
  /** El link de la ficha. */
  link: string;
  publishedAt: Date;
}

/** Todos los llamados vigentes del Estado, en una sola respuesta. */
export const OPEN_CALLS_LISTING = `${RSS}/tipo-pub/VIG`;

/** Las adjudicaciones publicadas o modificadas en un día, `YYYY-MM-DD`. */
export function awardsListing(day: string): string {
  const range = encodeURIComponent(`${day} 00:00:00_${day} 23:59:59`);
  return `${RSS}/tipo-pub/ADJ/tipo-fecha/MOD/orden/ORD_MOD/tipo-orden/DESC/rango-fecha/${range}`;
}

/** Lanza si la respuesta no es la lista: un portal caído no puede pasar por «hoy no hubo compras». */
export function parseListing(xml: string): PortalListing[] {
  const $ = load(xml, { xml: true });
  if (!$("rss > channel").length) throw new Error("the portal did not return a listing");
  return $("channel > item").toArray().flatMap((node) => {
    const item = $(node);
    const link = item.children("link").text().trim();
    const compraId = /\/id\/([a-z]?\d+)$/i.exec(link)?.[1];
    const publishedAt = new Date(item.children("pubDate").text());
    if (!compraId || Number.isNaN(publishedAt.getTime())) return [];
    return [{ compraId, title: item.children("title").text().trim(), link, publishedAt }];
  });
}

/** Los últimos `count` días, del más nuevo al más viejo, en la hora del portal. */
export function lastDays(count: number, now = new Date()): string[] {
  const today = sourceClock(now).getTime();
  return Array.from({ length: count }, (_, i) => new Date(today - i * 86_400_000).toISOString().slice(0, 10));
}
