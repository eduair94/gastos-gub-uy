/**
 * Arma un release OCDS a partir de una ficha de comprasestatales.gub.uy.
 *
 * El resultado tiene los mismos ids, fechas y campos que el archivo anual que publica ARCE en enero.
 * Así el archivo reemplaza la ficha sin duplicarla. Lo comprueba tests/unit/portal-release.test.ts,
 * con fichas de 2025 que existen en las dos fuentes.
 *
 * DIFERENCIAS CONOCIDAS con el archivo:
 *   - La cantidad conserva los decimales. El archivo los trunca.
 *   - El renglón lleva el número de ítem de la ficha. El archivo numera de nuevo por proveedor.
 *   - Un llamado no trae ítems: la ficha no los lista.
 *
 * Todo dato que falta corta con `null` o queda afuera. Nada se estima.
 */
import { load, type CheerioAPI } from "cheerio";
import { INTEGRATED_BUYERS } from "../../../shared/integrated-buyers";
import { itemPageUrls } from "../../../shared/utils/item-pages";
import { parseOfficialTotal, parseUyNumber } from "../../../shared/utils/comprasestatales-total";

const SITE = "https://www.comprasestatales.gub.uy";
const OCID_PREFIX = "ocds-yfs5dr-";

/** El tipo de documento como lo rotula la ficha → el prefijo del feed. */
const DOCUMENT_TYPES: Record<string, string> = { RUT: "R", "Cédula": "C", "Genérico": "G", "Empresa Extranjera": "X" };

/** El feed no publica método para los procedimientos que no están acá. */
const PROCUREMENT_METHODS: Array<[RegExp, string]> = [
  [/^Compra Directa/i, "open"],
  [/^Licitación (Abreviada|Pública)/i, "open"],
  [/^Llamado a Expresiones/i, "open"],
  [/^Compra por Excepción/i, "direct"],
  [/^(Concesión|Venta)/i, "limited"],
];

const MIME: Record<string, string> = {
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  txt: "text/plain",
  html: "text/html",
  zip: "application/zip",
  rar: "application/vnd.rar",
};

export interface PortalRelease {
  id: string;
  ocid: string;
  date: string;
  tag: string[];
  initiationType: "tender";
  parties: Array<Record<string, unknown>>;
  buyer: Record<string, unknown>;
  tender?: Record<string, unknown>;
  awards: Array<Record<string, unknown>>;
}

const clean = (text: string): string => text.replace(/[\s\u00a0]+/g, " ").trim();

/** «16/12/2026 19:30hs» o «16/12/2026» → el reloj del portal con Z, como lo escribe el feed. */
export function portalDate(text: string | null | undefined): string | null {
  const m = /(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2}))?/.exec(text ?? "");
  return m ? `${m[3]}-${m[2]}-${m[1]}T${m[4] ?? "00"}:${m[5] ?? "00"}:00Z` : null;
}

/** La moneda de «U$S B 10,00». `undefined` si el portal usa un símbolo que no conocemos. */
export function portalCurrency(price: string): string | undefined {
  const symbol = clean(price.replace(/[-\d.,]+/g, " "));
  if (symbol === "$") return "UYU";
  if (/^U\$S\s?[BP]?$/.test(symbol)) return "USD";
  if (symbol === "EUR" || symbol === "€") return "EUR";
  if (symbol === "UR") return "UYR";
  if (symbol === "UNIDAD INDEXADA" || symbol === "UI") return "UYI";
  return undefined;
}

/** El precio unitario y la moneda de cada ítem de una ficha de adjudicación, integrada o no. */
export function portalPrices(pages: string[]): Array<{ amount: number; currency: string | undefined }> {
  return pages.flatMap((html) => {
    const $ = load(html);
    return $(".desc-item").toArray().flatMap((node) => {
      const price = field($, "Precio unitario sin impuestos", $(node));
      const amount = price ? parseUyNumber(price) : null;
      return amount === null ? [] : [{ amount, currency: portalCurrency(price!) }];
    });
  });
}

/** El valor de un par «etiqueta: valor» de la ficha, o de un ítem. */
function field($: CheerioAPI, label: string, within?: ReturnType<CheerioAPI>): string | null {
  const li = (within ? within.find("li") : $("li"))
    .filter((_, el) => clean($(el).text()).replace(/:$/, "") === label).first();
  return li.length ? clean(li.next("li").text()) || null : null;
}

function documentOf(href: string, id: string, documentType: string, date: string) {
  const extension = /\.([a-z0-9]+)$/i.exec(href)?.[1]?.toLowerCase() ?? "";
  return {
    id,
    documentType,
    url: new URL(href, SITE).href,
    language: "es",
    datePublished: date,
    format: MIME[extension] ?? "application/octet-stream",
  };
}

/** Lo que puede diferir la suma de los renglones del total oficial, por redondeo. */
const TOTAL_TOLERANCE = 0.01;

/**
 * Lanza si los renglones leídos suman menos que el «Monto Total de la Compra».
 *
 * Es el control contra una ficha leída a medias. Compara con impuestos, como publica los dos la ficha,
 * y sólo cuando todos los renglones están en la moneda del total.
 */
function assertComplete(html: string, lines: Array<{ amount: number; currency: string | undefined }>): void {
  const total = parseOfficialTotal(html);
  if (!total || lines.some((line) => line.currency !== total.currency)) return;
  const sum = lines.reduce((acc, line) => acc + line.amount, 0);
  if (sum < total.amount * (1 - TOTAL_TOLERANCE)) {
    throw new UnreadablePageError(`lines add up to ${Math.round(sum)} of ${Math.round(total.amount)} ${total.currency}`);
  }
}

interface Header {
  title: string;
  method: string;
  buyer: { id: string; name: string };
  publishedAt: string;
}

/** El encabezado que comparten la ficha del llamado y la de la adjudicación. */
function header($: CheerioAPI): Header | null {
  const h2 = $("h2").first();
  const unit = clean(h2.find(".small").text()).split(" | ").at(-1) ?? "";
  const title = clean(h2.clone().children().remove().end().text());
  const buyerId = INTEGRATED_BUYERS[unit];
  if (unit && !buyerId) throw new UnreadablePageError(`unknown body «${unit}»`);
  const inWell = $(".well .h4").filter((_, el) => clean($(el).text()).startsWith("Fecha Publicación")).first().text();
  const publishedAt = portalDate(field($, "Fecha Publicación") ?? inWell);
  if (!title || !buyerId || !publishedAt) return null;
  return { title, method: title.replace(/\s+\S+$/, ""), buyer: { id: buyerId, name: unit }, publishedAt };
}

function base(kind: "adjudicacion" | "llamado", compraId: string, h: Header, contactPoint: Record<string, string>) {
  const buyer = { id: h.buyer.id, roles: ["buyer", "procuringEntity"], name: h.buyer.name, contactPoint };
  return {
    id: `${kind}-${compraId}`,
    ocid: `${OCID_PREFIX}${compraId}`,
    date: h.publishedAt,
    initiationType: "tender" as const,
    buyer,
    parties: [buyer] as Array<Record<string, unknown>>,
  };
}

/** La ficha no tiene la forma esperada. Distinto de una compra sin adjudicación. */
export class UnreadablePageError extends Error {}

/** `null` cuando la compra no se adjudicó. Lanza `UnreadablePageError` si no entiende la ficha. */
export function parsePortalAward(pages: string[], compraId: string): PortalRelease | null {
  const html = pages[0]!;
  if (itemPageUrls(html).length !== pages.length - 1) throw new UnreadablePageError("missing item pages");
  const $ = load(html);
  const h = header($);
  const resolution = field($, "Resolución");
  if (!h || !resolution) throw new UnreadablePageError("header");
  if (!/^Adjudicada/i.test(resolution)) return null;

  const awardDate = portalDate(field($, "Fecha de Compra") ?? field($, "Fecha Resolución")) ?? h.publishedAt;
  const documents = $('a[href^="/Resoluciones/"]').toArray().flatMap((a) => {
    const href = $(a).attr("href")!;
    if (/\/acta_/i.test(href)) return [documentOf(href, `resol-${compraId}`, "awardNotice", h.publishedAt)];
    if (/\/reiter(acion)?_/i.test(href)) return [documentOf(href, `reiter-${compraId}`, "reiteracionGasto", h.publishedAt)];
    return [];
  });

  const bySupplier = new Map<string, { name: string; items: Array<Record<string, unknown>> }>();
  const taxedLines: Array<{ amount: number; currency: string | undefined }> = [];
  const itemsOf = (page: string) => page.slice(page.indexOf("desc-item"), page.indexOf('<div id="pagination">'));
  if (new Set(pages.map(itemsOf)).size !== pages.length) throw new UnreadablePageError("repeated item page");
  const nodes = pages.flatMap((page, i) => {
    const doc = i === 0 ? $ : load(page);
    return doc(".desc-item").toArray().map((node) => ({ $: doc, node }));
  });
  for (const { $, node } of nodes) {
    const item = $(node);
    const provider = item.find(".provider-name");
    const name = clean(provider.find("strong").text());
    const doc = /^\((.+?)\s+(\S+)\)$/.exec(clean(provider.find("span").text()));
    const prefix = doc && DOCUMENT_TYPES[doc[1]!];
    const price = field($, "Precio unitario sin impuestos", item);
    const quantity = /^([\d.,]+)\s*(.*)$/.exec(field($, "Cantidad", item) ?? "");
    // Una ficha a medio leer daría un total menor que el real, sin ningún aviso.
    if (!name || !prefix || !quantity || !price) throw new UnreadablePageError("item");

    const title = item.find("h3").first().clone();
    const nro = /\d+/.exec(title.find(".buy-item-title-small").text())?.[0] ?? "";
    title.children().remove();
    const amount = parseUyNumber(price);
    const currency = portalCurrency(price);
    if (amount === null || (amount !== 0 && !currency)) throw new UnreadablePageError(`price ${price}`);

    const taxed = field($, "Monto total con impuestos", item);
    taxedLines.push({ amount: (taxed && parseUyNumber(taxed)) || 0, currency: taxed ? portalCurrency(taxed) : undefined });

    const id = `${prefix}/${doc![2]}`;
    const supplier = bySupplier.get(id) ?? { name, items: [] };
    supplier.items.push({
      id: nro,
      quantity: parseUyNumber(quantity[1]!),
      classification: { id: "0", description: clean(title.text()), scheme: "x_ODG" },
      unit: { id: "", name: quantity[2] || "-----", value: { amount: price.includes("-") ? -amount : amount, currency: currency ?? "UYU" } },
    });
    bySupplier.set(id, supplier);
  }
  if (!bySupplier.size) throw new UnreadablePageError("no items");
  assertComplete(html, taxedLines);

  const release = base("adjudicacion", compraId, h, {});
  for (const [id, s] of bySupplier) release.parties.push({ id, roles: ["supplier"], name: s.name });
  return {
    ...release,
    tag: ["award"],
    awards: [...bySupplier].map(([id, s]) => ({
      id,
      title: id,
      date: awardDate,
      status: "active",
      items: s.items,
      suppliers: [{ id, name: s.name }],
      documents,
    })),
  };
}

export function parsePortalCall(html: string, compraId: string): PortalRelease {
  const $ = load(html);
  const h = header($);
  const description = clean($(".buy-object").first().text());
  if (!h) throw new UnreadablePageError("header");

  // La lista trae sólo llamados vigentes. Sin fecha de cierre quedaría abierto para siempre.
  const deadline = portalDate(/Recepción de ofertas hasta:([^]*?)hs/.exec($("body").text())?.[1]);
  if (!deadline) throw new UnreadablePageError("no deadline");
  const enquiriesUntil = portalDate(field($, "Aclaraciones hasta el"));
  const address = $("address").filter((_, el) => $(el).closest(".well").length > 0).first();
  const phone = clean(address.contents().filter((_, el) => el.type === "text").text());
  const contact = {
    name: clean(address.children("strong").text()),
    email: clean(address.find('a[href^="mailto:"]').text()),
    telephone: phone,
  };
  const contactPoint = Object.fromEntries(Object.entries(contact).filter(([, value]) => value));

  const documents = $('a[href^="/Pliegos/"]').toArray().map((a) =>
    documentOf($(a).attr("href")!, `pliego-${compraId}`, "biddingDocuments", h.publishedAt));
  $(".aclaration-container tr").each((_, row) => {
    const href = $(row).find('a[href^="/Aclaraciones/"]').attr("href");
    if (!href) return;
    const cell = $(row).find("td").first();
    const published = portalDate(cell.find("strong").text()) ?? h.publishedAt;
    const label = clean(cell.clone().children().remove().end().text());
    const id = /([^/]+)\.[a-z0-9]+$/i.exec(href)?.[1] ?? href;
    documents.push({ ...documentOf(href, id, "clarifications", published), ...(label ? { description: label } : {}) });
  });

  const methodCode = PROCUREMENT_METHODS.find(([pattern]) => pattern.test(h.method))?.[1];
  const opening = portalDate(field($, "Acto de Apertura"));
  const submission = [
    ["Lugar de entrega", field($, "Lugar de entrega de ofertas")],
    ["Fecha y hora de apertura", opening],
    ["Fecha de solicitud de prorroga", portalDate(field($, "Prórrogas hasta el"))],
    ["Lugar de la apertura", field($, "Lugar acto de Apertura")],
  ].filter(([, value]) => value).map(([label, value]) => `${label}: ${value}`).join(";");

  return {
    ...base("llamado", compraId, h, contactPoint),
    tag: ["tender"],
    awards: [],
    tender: {
      id: compraId,
      hasEnquiries: false,
      procurementMethodDetails: h.method,
      ...(methodCode ? { procurementMethod: methodCode } : {}),
      title: h.title,
      // ANTEL publica llamados sin objeto. El archivo anual también omite el campo.
      ...(description ? { description } : {}),
      tenderPeriod: { startDate: h.publishedAt, endDate: deadline },
      ...(enquiriesUntil ? { enquiryPeriod: { startDate: h.publishedAt, endDate: enquiriesUntil } } : {}),
      procuringEntity: h.buyer,
      submissionMethodDetails: submission,
      documents,
    },
  };
}
