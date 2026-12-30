/**
 * Lee la página de licitaciones de Salto Grande y sus avisos. Puro: no pide nada y no escribe nada.
 *
 * La Comisión Técnica Mixta es un organismo de Uruguay y Argentina. Compra con sus propias normas y
 * publica en su sitio, así que el feed OCDS no la tiene.
 */
import * as cheerio from "cheerio";
import type { IOpenCallDocument } from "../../../../shared/types/monitor";
import { normalizeText } from "../../../../shared/utils/text";
import { buildSearchText, deriveStatus } from "../project";
import type { OpenCallProjection } from "../project";

export const SG_ORIGIN = "https://www.saltogrande.org";
export const SG_LIST = `${SG_ORIGIN}/licitaciones.php`;
export const SG_BUYER = { id: "saltogrande", name: "Comisión Técnica Mixta de Salto Grande" };

export interface SgListed {
  compraId: string;
  /** «Licitación Pública SG 790». */
  reference: string;
  object: string;
  documents: IOpenCallDocument[];
}

// El sitio guardó «�» donde había comillas.
const clean = (text: string): string => text.replace(/\uFFFD/g, " ").replace(/\s+/g, " ").trim();

/**
 * Los llamados de la página, sin repetir la versión en portugués.
 *
 * Quedan afuera los que no llevan número «SG», porque nada los identifica de una corrida a la otra,
 * y los que el organismo reserva para empresas argentinas. Lanza si la página no trae ninguno.
 */
export function parseSgList(html: string): SgListed[] {
  const $ = cheerio.load(html);
  const byId = new Map<string, SgListed>();
  const articles = $("article").toArray().filter((a) => $(a).find("h3 font").length && $(a).find("a[href*='.pdf']").length);
  for (const article of articles) {
    const heading = $(article).find("h3").first();
    const label = clean(heading.find("font").first().text());
    const object = clean(heading.clone().children("font").remove().end().text()).replace(/^["“]+|["”]+$/g, "").trim();
    // «LICITACIÓN PÚBLICA CONTRATO SG 790», «LICITACIÓN PRIVADA SG-814».
    const m = /^(.*?)\s*(?:contrato\s+)?SG[\s-]*(\d+)$/i.exec(label);
    if (!m || !object || /(?:prestador|proveedor|empresa)\w* argentin/.test(normalizeText(object))) continue;
    const compraId = `saltogrande-${m[2]}`;
    if (byId.has(compraId)) continue;

    const documents: IOpenCallDocument[] = [];
    let section = "";
    for (const el of $(article).find("h6, a[href]").toArray()) {
      if (el.tagName === "h6") {
        section = clean($(el).text());
        continue;
      }
      const href = $(el).attr("href")!;
      if (!URL.canParse(href, SG_ORIGIN)) continue;
      const url = new URL(href, SG_ORIGIN);
      if (url.origin !== SG_ORIGIN || !/\.pdf$/i.test(url.pathname)) continue;
      documents.push({
        title: clean($(el).text()) || section,
        url: url.toString(),
        format: "application/pdf",
        documentType: /circular/i.test(section) ? "clarifications" : /aviso/i.test(section) ? "tenderNotice" : "biddingDocuments",
      });
    }
    const method = m[1]!.toLowerCase().replace(/(^|\s)(\p{L})/gu, (x) => x.toUpperCase());
    byId.set(compraId, { compraId, reference: `${method || "Licitación"} SG ${m[2]}`, object, documents });
  }
  if (!articles.length) throw new Error("saltogrande.org: la página no trae licitaciones legibles");
  return [...byId.values()];
}

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const LONG_DATE = String.raw`(?:[a-z]+ )?(\d{1,2})[°º]? de ([a-z]+) (?:de|del) (\d{4})`;
const HOUR = String.raw`(\d{1,2})[:.](\d{2})`;

/** La hora de Uruguay escrita como la escribe el feed (ver shared/utils/deadline.ts). Argentina tiene la misma. */
function at(day: string, month: string, year: string, hour: string, minute: string): Date | null {
  const m = /^\d+$/.test(month) ? Number(month) : MONTHS.indexOf(month === "setiembre" ? "septiembre" : month) + 1;
  if (!m) return null;
  const date = new Date(Date.UTC(Number(year), m - 1, Number(day), Number(hour), Number(minute)));
  return date.getUTCDate() === Number(day) && date.getUTCMonth() === m - 1 ? date : null;
}

/** El plazo que escribe el aviso, o `null`. */
export function noticeDeadline(notice: string): Date | null {
  const text = normalizeText(notice).replace(/\s+/g, " ");
  const long = new RegExp(`limite para la presentacion de ofertas:? ${LONG_DATE},? a las ${HOUR}`).exec(text);
  if (long) return at(long[1]!, long[2]!, long[3]!, long[4]!, long[5]!);
  const short = new RegExp(String.raw`a mas tardar a las ${HOUR} (?:horas|hs\.?) del (\d{1,2})/(\d{1,2})/(\d{4})`).exec(text);
  return short ? at(short[3]!, short[4]!, short[5]!, short[1]!, short[2]!) : null;
}

/**
 * El plazo después de una circular: el mismo, uno nuevo, o `null` si lo cambia y no se entiende a cuándo.
 *
 * El 16-12-2026 la circular 1 de SG 790 lo corrió seis semanas y el aviso siguió con la fecha vieja.
 */
export function deadlineAfter(circular: string, deadline: Date): Date | null {
  const text = normalizeText(circular).replace(/\s+/g, " ");
  const change = /(?:posterg|prorrog|nueva fecha)[^.]{0,120}(?:apertura|presentacion|recepcion|ofertas)/.exec(text);
  if (!change) return deadline;
  const rest = text.slice(change.index);
  const date = new RegExp(`nueva fecha[^.]{0,80}? ${LONG_DATE}`).exec(rest)
    ?? new RegExp(`(?:hasta|para) el (?:dia )?${LONG_DATE}`).exec(rest);
  if (!date) return null;
  const hour = new RegExp(`ofertas seran recibidas hasta las ${HOUR}`).exec(rest);
  return at(date[1]!, date[2]!, date[3]!, hour?.[1] ?? String(deadline.getUTCHours()), hour?.[2] ?? String(deadline.getUTCMinutes()));
}

export function sgCall(listed: SgListed, endDate: Date, postponed: boolean, now: Date): OpenCallProjection {
  const circulars = listed.documents.filter((d) => d.documentType === "clarifications").length;
  const title = `${listed.reference} - ${listed.object}`;
  return {
    compraId: listed.compraId,
    source: "saltogrande",
    sourceUrl: SG_LIST,
    latestReleaseId: listed.compraId,
    sourceReleaseIds: [],
    title,
    description: "Organismo binacional de Uruguay y Argentina. Compra con sus propias normas. El plazo sale de su aviso y de sus circulares.",
    buyer: SG_BUYER,
    procuringEntity: {},
    contact: { email: "adquisiciones@saltogrande.org" },
    procurementMethodDetails: listed.reference.replace(/ SG \d+$/, ""),
    status: deriveStatus({
      latestTenderKind: postponed ? "ajuste_llamado" : circulars ? "aclar_llamado" : "llamado",
      endDate,
      hasAward: false,
    }, now),
    tenderPeriod: { endDate },
    items: [],
    classificationSet: [],
    searchText: buildSearchText(title, SG_BUYER.name, []),
    documents: listed.documents,
  };
}
