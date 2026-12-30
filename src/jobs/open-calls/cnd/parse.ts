/**
 * Lee las páginas de llamados.cnd.org.uy. Puro: no pide nada y no escribe nada.
 *
 * La Corporación Nacional para el Desarrollo compra con fideicomisos y convenios. Publica esos
 * llamados en su propio sitio y no en Compras Estatales, así que el feed OCDS no los tiene.
 */
import * as cheerio from "cheerio";
import type { IOpenCallDocument, OpenCallStatus } from "../../../../shared/types/monitor";
import { normalizeText } from "../../../../shared/utils/text";
import { buildSearchText, deriveStatus } from "../project";
import type { OpenCallProjection } from "../project";

export const CND_ORIGIN = "https://llamados.cnd.org.uy";
export const CND_BUYER = { id: "cnd", name: "Corporación Nacional para el Desarrollo (CND)" };

/** Las dos listas del sitio: ofertas en línea, y ofertas o precios que se entregan de otra forma. */
export const CND_LISTS = ["/es/llamados-a-ofertas-en-linea", "/es/otros-llamados"];

export interface CndListed {
  url: string;
  title: string;
  /** La hora de Uruguay escrita como la escribe el feed (ver shared/utils/deadline.ts). */
  endDate: Date;
  /** El sitio escribe «cerrado», «Adjudicado», «Frustrado» o «Desierto». */
  finished: boolean;
}

const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();

/**
 * «Vie, 08/01/2027 - 11:00» → 2027-01-08T11:00Z.
 *
 * TRAMPA. Leé el texto y no el atributo `datetime`. En la lista en línea el atributo trae «00Z».
 */
export function cndDate(text: string): Date | undefined {
  const m = /(\d{2})\/(\d{2})\/(\d{4})(?:\s*-\s*(\d{2}):(\d{2}))?/.exec(text);
  if (!m) return undefined;
  const date = new Date(`${m[3]}-${m[2]}-${m[1]}T${m[4] ?? "00"}:${m[5] ?? "00"}:00Z`);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

/** Una dirección https del propio sitio, o `null`. Lo que escribe un tercero no decide a dónde enlazamos. */
function ownUrl(href: string | undefined): string | null {
  if (!href) return null;
  try {
    const url = new URL(href, CND_ORIGIN);
    return url.origin === CND_ORIGIN ? url.toString() : null;
  } catch {
    return null;
  }
}

/** Lanza si la página no trae la tabla: un sitio caído o rediseñado no es «no hay llamados». */
export function parseCndList(html: string): CndListed[] {
  const $ = cheerio.load(html);
  const rows = $("tbody tr").toArray();
  const listed: CndListed[] = [];
  for (const row of rows) {
    const cell = (field: string) => $(row).find(`td.views-field-${field}`);
    const link = cell("title").find("a").first();
    const url = ownUrl(link.attr("href"));
    // Cada lista llama distinto a la columna del plazo. En las dos es el primer `<time>` de la fila.
    const endDate = cndDate($(row).find("time").first().text());
    if (!url || !endDate) continue;
    const result = oneLine(cell("field-resultado").text());
    const state = normalizeText(cell("field-estado").text());
    listed.push({ url, title: oneLine(link.text()), endDate, finished: Boolean(result) || state.includes("cerrado") });
  }
  if (!listed.length) throw new Error(`llamados.cnd.org.uy: la lista no trae llamados legibles (${rows.length} filas)`);
  return listed;
}

/** «Llamado N° 7/2026 –», «9172/2026 -», «Llamado 16 -», «Llamado 21.2026:». */
const REFERENCE = /^(\D{0,40}?\d+(?:[./]\d{4})?)\s*[–:-]\s*(.+)$/;

/** La referencia en un título normalizado. El separador es opcional: «Llamado N° 1/2026 Contratación de…». */
const NORMALIZED_REFERENCE = /^(?:(?:llamado|tdr|ref\.?) *)?(?:n\.? ?[°º] *)?\d+(?: ?[./] ?\d{2,4})? *[–:.-]* */;

/** Lo que el título escribe entre la referencia y el puesto. */
const LEAD_IN = /^(?:convenio [^–-]{1,40} [–-] *|contratacion (?:de )?(?:(?:una?|\d+) )?|servicios profesionales *[–-] *|llamado a |perfil )/;

const PERSON = new RegExp(
  "^(?:licenciad[oa]s?|arquitect[oa]s?|ingenier[oa]s?|abogad[oa]s?|contador(?:/a|(?:a|es)? public[oa]s?)"
  + "|escriban[oa]s?|psicolog[oa]s?|economistas?|medic[oa]s?|tecnic[oa]s?|especialistas?|sobrestantes?|ayudantes?"
  + "|coordinador(?:es|a)?|consultor(?:es)?|profesional(?:es)?|asistentes?|trabajador(?:/a|a|es)? social(?:es)?)\\b",
);

/**
 * El llamado busca una persona para un puesto, no una oferta de una empresa.
 *
 * El 29-12-2026 eran 25 de los 42 vigentes, 17 del mismo programa. Quien vende al Estado no los busca.
 * «Consultora» y «Consultoría» son de una empresa y se quedan.
 */
export function isPersonalHiring(title: string): boolean {
  let subject = normalizeText(title).replace(NORMALIZED_REFERENCE, "");
  while (LEAD_IN.test(subject)) subject = subject.replace(LEAD_IN, "");
  return PERSON.test(subject);
}

const DOCUMENT_FIELDS: Record<string, string> = {
  "field-pliegos": "biddingDocuments",
  "field-bases": "biddingDocuments",
  "field-terminos-de-referencia": "biddingDocuments",
  "field-anexo": "biddingDocuments",
  "field-enmiendas": "clarifications",
  // Así lo escribe el sitio.
  "field-cominicados": "clarifications",
};

/** Un código como «H9» no dice qué se compra. */
const MIN_SUBJECT_CHARS = 5;

/** La ficha de un llamado, o `null` si la página no es una ficha con plazo. */
export function parseCndCall(html: string, url: string, now: Date): OpenCallProjection | null {
  const $ = cheerio.load(html);
  const article = $("article[data-history-node-id]").first();
  const nid = article.attr("data-history-node-id");
  const field = (name: string) => article.find(`.field--name-${name}`).first();
  const value = (name: string): string => oneLine(field(name).find(".field__item").first().text());

  const heading = oneLine(field("field-display-title").text());
  const endDate = cndDate(field("field-fecha-y-hora-limite-de-lis").text());
  if (!nid || !/^\d+$/.test(nid) || !heading || !endDate) return null;

  const documents: IOpenCallDocument[] = [];
  let amended = false;
  let clarified = false;
  for (const [name, documentType] of Object.entries(DOCUMENT_FIELDS)) {
    for (const link of field(name).find("a[type]").toArray()) {
      const docUrl = ownUrl($(link).attr("href"));
      if (!docUrl || documents.some((d) => d.url === docUrl)) continue;
      documents.push({
        title: oneLine($(link).text()).replace(/^Descargar /, ""),
        url: docUrl,
        format: $(link).attr("type")?.split(";")[0]?.trim(),
        documentType,
      });
      amended ||= name === "field-enmiendas";
      clarified ||= name === "field-cominicados";
    }
  }

  const body = field("body");
  body.find("p, li, br").append(" ");
  const text = oneLine(body.text());
  const [, reference, subject] = REFERENCE.exec(heading) ?? [];
  const bareCode = reference && subject && subject.length < MIN_SUBJECT_CHARS;
  const title = bareCode ? reference.trim() : heading;
  const description = (bareCode ? `${subject}. ${text}` : text) || undefined;

  const program = value("field-categoria-de-llamado");
  const email = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/.exec(value("field-consultas"))?.[0]?.toLowerCase();
  const status: OpenCallStatus = deriveStatus({
    latestTenderKind: amended ? "ajuste_llamado" : clarified ? "aclar_llamado" : "llamado",
    endDate,
    hasAward: false,
  }, now);
  const compraId = `cnd-${nid}`;

  return {
    compraId,
    source: "cnd",
    sourceUrl: url,
    latestReleaseId: compraId,
    sourceReleaseIds: [],
    title,
    description,
    buyer: CND_BUYER,
    procuringEntity: { name: program || undefined },
    ...(email ? { contact: { email } } : {}),
    procurementMethodDetails: /^pedido (?:de|a) precios?/i.test(heading) ? "Pedido de Precios" : "Llamado a Ofertas",
    status,
    publishDate: cndDate(field("field-fecha-de-creacion").text()) ?? cndDate(field("field-fecha-de-creacion-v2").text()),
    tenderPeriod: { endDate },
    items: [],
    classificationSet: [],
    searchText: buildSearchText(heading, `${text} ${program} ${CND_BUYER.name}`, []),
    documents,
  };
}
