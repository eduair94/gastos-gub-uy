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
  let numbered = 0;
  const articles = $("article").toArray().filter((a) => $(a).find("h3 font").length && $(a).find("a[href*='.pdf']").length);
  for (const article of articles) {
    const heading = $(article).find("h3").first();
    const label = clean(heading.find("font").first().text());
    const object = clean(heading.clone().children("font").remove().end().text()).replace(/^["“]+|["”]+$/g, "").trim();
    // «LICITACIÓN PÚBLICA CONTRATO SG 790», «LICITACIÓN PRIVADA SG-814».
    const m = /^(.*?)\s*(?:contrato\s+)?SG[\s-]*(\d+)$/i.exec(label);
    if (m) numbered++;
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
  // Sin ningún número «SG» el sitio cambió cómo los escribe. Una lista vacía cerraría todo lo vigente.
  if (!numbered) throw new Error("saltogrande.org: la página no trae licitaciones legibles");
  return [...byId.values()];
}

/** Si la página todavía nombra el llamado, aunque la lista no lo haya podido leer. */
export function mentionsCall(html: string, compraId: string): boolean {
  const number = compraId.replace("saltogrande-", "");
  return new RegExp(String.raw`\bSG[\s\-.nº°]*${number}\b`, "i").test(cheerio.load(html)("article").text());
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

const CHANGE = /posterg|prorr?og|exten[ds]|extiend|ampli|traslad|modific|reprogram|aplaz|diferi|adelant|cambi|nuev[ao] (?:fecha|plazo|horario)/;
const RECEPTION = /(?:apertura|presentacion|recepcion|entrega|recib\w+)[^.]{0,40}(?:ofert|propuest|sobre|licitacion|llamado)|(?:ofert|propuest)\w* [^.]{0,40}recib/;
const DEADLINE_WORD = /plazo|apertura|fecha limite/;
const OTHER_DATE = /visita|consulta|reunion/;

/** Los días que nombra una frase, a la hora del plazo vigente. */
function daysIn(sentence: string, deadline: Date): Date[] {
  const hour = String(deadline.getUTCHours());
  const minute = String(deadline.getUTCMinutes());
  return [
    ...[...sentence.matchAll(new RegExp(LONG_DATE, "g"))],
    ...[...sentence.matchAll(/(\d{1,2})[/-](\d{1,2})[/-](\d{4})/g)],
  ].flatMap((m) => at(m[1]!, m[2]!, m[3]!, hour, minute) ?? []);
}

/** La hora más temprana que nombra una frase. Con dos horas, la recepción es antes que la apertura. */
function hourIn(sentence: string): [string, string] | null {
  const hours = [...sentence.matchAll(new RegExp(String.raw`\b${HOUR}\b(?: ?(p)\.? ?m\b)?`, "g"))]
    .map((m) => [Number(m[1]) + (m[3] && Number(m[1]) < 12 ? 12 : 0), Number(m[2])] as const)
    .filter(([h, min]) => h < 24 && min < 60)
    .sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  return hours[0] ? [String(hours[0][0]), String(hours[0][1])] : null;
}

/**
 * El plazo después de una circular: el mismo objeto, uno nuevo, o `null` si la circular lo puede haber
 * cambiado y no se entiende a cuándo.
 *
 * El 16-12-2026 la circular 1 de SG 790 lo corrió seis semanas y el aviso siguió con la fecha vieja.
 * Ante la duda contesta `null`: una fecha que falta manda a leer la circular, una fecha vieja hace perder
 * el llamado. Por eso toma una fecha sólo de una frase que habla del cambio y nombra un único día posterior.
 */
export function deadlineAfter(circular: string, deadline: Date): Date | null {
  const sentences = normalizeText(circular).split(/[.;] /);
  let result = deadline;
  for (const sentence of sentences) {
    const changes = CHANGE.test(sentence);
    const reception = RECEPTION.test(sentence);
    const later = new Map(daysIn(sentence, deadline).filter((d) => d > deadline).map((d) => [d.getTime(), d]));
    if (OTHER_DATE.test(sentence)) {
      if (changes && reception) return null;
      continue;
    }
    if (!changes) {
      if (reception && later.size) return null;
      continue;
    }
    if (!reception && !DEADLINE_WORD.test(sentence)) continue;
    const [day] = later.values();
    if (!day || later.size > 1 || (result !== deadline && result.getTime() !== day.getTime())) return null;
    result = day;
    const hour = hourIn(sentence) ?? hourIn(sentences.find((s) => /ofertas seran recibidas/.test(s)) ?? "");
    if (hour) result = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), Number(hour[0]), Number(hour[1])));
  }
  return result;
}

/** Sin `endDate`, una circular cambió el plazo y no se entiende a cuándo: la ficha lo dice y no da fecha. */
export function sgCall(listed: SgListed, endDate: Date | undefined, postponed: boolean, now: Date): OpenCallProjection {
  const circulars = listed.documents.filter((d) => d.documentType === "clarifications").length;
  const title = `${listed.reference} - ${listed.object}`;
  return {
    compraId: listed.compraId,
    source: "saltogrande",
    sourceUrl: SG_LIST,
    latestReleaseId: listed.compraId,
    sourceReleaseIds: [],
    title,
    description: `Organismo binacional de Uruguay y Argentina. Compra con sus propias normas. ${endDate
      ? "El plazo sale de su aviso y de sus circulares."
      : "Una circular puede haber cambiado el plazo y este sitio no pudo leer la fecha. Leé la circular antes de ofertar."}`,
    buyer: SG_BUYER,
    procuringEntity: {},
    contact: { email: "adquisiciones@saltogrande.org" },
    procurementMethodDetails: listed.reference.replace(/ SG \d+$/, ""),
    status: deriveStatus({
      latestTenderKind: postponed ? "ajuste_llamado" : circulars ? "aclar_llamado" : "llamado",
      endDate,
      hasAward: false,
    }, now),
    tenderPeriod: endDate ? { endDate } : undefined,
    items: [],
    classificationSet: [],
    searchText: buildSearchText(title, SG_BUYER.name, []),
    documents: listed.documents,
  };
}
