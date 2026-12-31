/**
 * A public-information request (Ley 18.381) about one purchase, ready to send — issue #30.
 *
 * A reader's request: the site writes it and the person sends it. Article 13 asks for the identity,
 * address and contact of the requester, so the site cannot send it in a reader's name.
 *
 * The site's own request (`buildAnomalyRequest`): the owner signs it and
 * src/jobs/info-requests.ts sends it. The identity never enters this file.
 *
 * quesabes.uy (DATA Uruguay) does the delivery: it mails the request to the body and publishes the
 * request and the answer. It runs Alaveteli, whose form accepts `title` and `body` in the
 * URL. Every slug below opened that form on 24-12-2026.
 *
 * The letter is always in Spanish: its reader is a Uruguayan public office.
 */

import type { RequestPurchase } from "./info-requests/select";

/** Buyers with their own page on quesabes.uy, by exact `buyer.id`. They win over the inciso. */
const AUTHORITY_BY_BUYER: Readonly<Record<string, string>> = {
  "1-1": "senadores",
  "1-2": "camara_de_representantes",
  "1-3": "cadministradora",
  "2-8": "onsc",
  "2-11": "secretaria_nacional_de_deporte",
  "81-1": "icanelones",
  "84-1": "intendencia_de_durazno",
  "85-1": "intendencia_departamental_de_flores",
  "86-1": "intendencia_departamental_de_florida",
  "87-1": "intendencia_departamental_de_lavalleja",
  "88-1": "intendencia_de_maldonado",
  "93-1": "intendencia_de_salto",
  "98-1": "im",
  "99-1": "congresointendentes",
};

/**
 * The head of each inciso, by the number before the dash of `buyer.id`. An executing unit answers
 * through its ministry. Incisos 80-98 are absent on purpose: there `-1` is the Intendencia and `-2` the
 * Junta, two different bodies.
 */
const AUTHORITY_BY_INCISO: Readonly<Record<string, string>> = {
  "2": "presidencia",
  "3": "defensa",
  "4": "interior",
  "5": "mef",
  "6": "exteriores",
  "7": "mgap",
  "8": "miem",
  "9": "mtd",
  "10": "mtop",
  "11": "mec",
  "12": "msp",
  "13": "mtss",
  "14": "mvotma",
  "15": "mides",
  "16": "pj",
  "17": "tcr",
  "18": "electoral",
  "19": "tca",
  "25": "anep",
  "26": "udelar",
  "27": "inau",
  "28": "bps",
  "29": "asse",
  "32": "inumet",
  "33": "fiscalia_de_corte",
  "34": "jutep",
  "35": "inisa",
  "36": "ma",
  "50": "bcu",
  "51": "brou_banco_republica",
  "52": "bhu",
  "53": "bse",
  "60": "ancap",
  "61": "ute",
  "62": "afe",
  "64": "administracion_nacional_de_puertos",
  "65": "antel",
  "66": "ose",
  "67": "anc",
  "68": "anv",
  "69": "urea",
  "70": "inc",
  "71": "ursc",
};

/** What a person can ask for, with the sentence that goes in the letter. */
export const INFO_REQUEST_TOPICS = {
  resolucion: "La resolución de adjudicación y los informes técnicos y jurídicos que la fundamentan.",
  ofertas: "Las ofertas presentadas, con sus precios, y el cuadro comparativo.",
  pliego: "El pliego de condiciones, con sus aclaraciones y modificaciones.",
  contrato: "El contrato firmado, con sus ampliaciones y modificaciones.",
  pagos: "Las facturas y las órdenes de pago, con fecha e importe.",
  cumplimiento: "Las actas de recepción, los remitos o los informes que acreditan la entrega.",
} as const;

export type InfoRequestTopic = keyof typeof INFO_REQUEST_TOPICS;
export const INFO_REQUEST_TOPIC_KEYS = Object.keys(INFO_REQUEST_TOPICS) as InfoRequestTopic[];

export interface InfoRequestPurchase {
  /** Number of the purchase on comprasestatales.gub.uy. */
  compraId: string;
  organism: string;
  /** What was bought. */
  subject?: string | undefined;
  suppliers?: string[] | undefined;
  officialUrl: string;
}

export interface InfoRequest {
  title: string;
  body: string;
}

export function infoRequestAuthority(buyerId: string | null | undefined): string | null {
  if (!buyerId) {
    return null;
  }
  return AUTHORITY_BY_BUYER[buyerId] ?? AUTHORITY_BY_INCISO[buyerId.split("-")[0]!] ?? null;
}

const SUBJECT_MAX = 300;

/** How every letter ends, whoever signs it. */
const CLOSING = [
  "Si una parte es reservada o confidencial, pido que entreguen el resto e indiquen la resolución que la clasifica.",
  "El artículo 15 de la ley fija un plazo máximo de veinte días hábiles.",
  "Atentamente,",
] as const;

/** Longest prefix of whole words, so the letter never cuts a word in two. */
function clip(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length <= max ? clean : `${clean.slice(0, max).replace(/\s+\S*$/, "")}…`;
}

export function buildInfoRequest(purchase: InfoRequestPurchase, topics: readonly InfoRequestTopic[]): InfoRequest {
  const facts = [
    `Compra N.º ${purchase.compraId}`,
    purchase.subject ? `Objeto: ${clip(purchase.subject, SUBJECT_MAX)}` : null,
    purchase.suppliers?.length ? `Adjudicatario: ${clip(purchase.suppliers.join(", "), SUBJECT_MAX)}` : null,
    `Ficha oficial: ${purchase.officialUrl}`,
  ].filter((line): line is string => line !== null);

  const body = [
    `Sres. ${purchase.organism}:`,
    "Al amparo de la Ley 18.381 de acceso a la información pública, solicito información sobre esta compra:",
    facts.map((line) => `- ${line}`).join("\n"),
    "Pido copia digital de:",
    // The order of the letter is fixed, whatever the order of the clicks.
    INFO_REQUEST_TOPIC_KEYS.filter((key) => topics.includes(key))
      .map((key, i) => `${i + 1}. ${INFO_REQUEST_TOPICS[key]}`)
      .join("\n"),
    ...CLOSING,
  ].join("\n\n");

  return { title: `Documentos de la compra N.º ${purchase.compraId}`, body };
}

/** What the site asks for in its own requests. Existing documents only: article 14 of the law. */
export const ANOMALY_DOCUMENTS = [
  INFO_REQUEST_TOPICS.resolucion,
  INFO_REQUEST_TOPICS.ofertas,
  INFO_REQUEST_TOPICS.pagos,
  INFO_REQUEST_TOPICS.cumplimiento,
  "Si el precio publicado tiene un error de carga, el documento que lo corrige.",
] as const;

/** A longer list does not fit in the subject of a mail. */
const TITLE_PURCHASES = 5;

export function publishedPrice(amount: number, currency: string): string {
  const figure = new Intl.NumberFormat("es-UY", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount);
  return `${currency === "UYU" ? "$" : currency} ${figure}`;
}

/**
 * The request the site sends on its own about purchases with an unexplained price.
 *
 * It states only what the official record publishes and never why the purchase was picked. The
 * identity of the signer is NOT here: it is added when the letter leaves, and it is never stored.
 */
export function buildAnomalyRequest(authorityName: string, purchases: readonly RequestPurchase[]): InfoRequest {
  const one = purchases.length === 1;
  const facts = purchases.map((p, i) => [
    `${i + 1}. Compra N.º ${p.compraId}, ${p.organism}`,
    p.subject ? `   Objeto: ${clip(p.subject, SUBJECT_MAX)}` : null,
    ...p.items.map(item => `   Artículo: ${clip(item.description, SUBJECT_MAX)}. Precio unitario publicado: ${publishedPrice(item.unitPrice, item.currency)}`),
    p.suppliers.length ? `   Adjudicatario: ${clip(p.suppliers.join(", "), SUBJECT_MAX)}` : null,
    `   Ficha oficial: ${p.officialUrl}`,
  ].filter((line): line is string => line !== null).join("\n"));

  const body = [
    `Sres. ${authorityName}:`,
    `Al amparo de la Ley 18.381 de acceso a la información pública, solicito información sobre ${one ? "esta compra" : "estas compras"}:`,
    ...facts,
    `${one ? "Pido" : "De cada compra pido"} copia digital de:`,
    ANOMALY_DOCUMENTS.map((text, i) => `${i + 1}. ${text}`).join("\n"),
    ...CLOSING,
  ].join("\n\n");

  const shown = purchases.slice(0, TITLE_PURCHASES).map(p => p.compraId).join(", ");
  const rest = purchases.length - TITLE_PURCHASES;
  const numbers = rest > 0 ? `${shown} y ${rest} más` : shown;
  return { title: `Solicitud de acceso a la información (Ley 18.381): ${one ? "compra" : "compras"} N.º ${numbers}`, body };
}

/** The prefilled form on quesabes.uy, or null when the body has no page there. */
export function infoRequestUrl(buyerId: string | null | undefined, request: InfoRequest): string | null {
  const authority = infoRequestAuthority(buyerId);
  if (!authority) {
    return null;
  }
  const query = new URLSearchParams({ title: request.title, body: request.body });
  return `https://quesabes.uy/new/${authority}?${query.toString()}`;
}
