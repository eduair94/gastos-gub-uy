/**
 * La respuesta de un organismo a un pedido: qué dijo y qué se publica.
 *
 * REGLA: la IA clasifica, pero no redacta. El sitio publica una causa de lista cerrada y una cita
 * textual. `verifyReading` busca la cita en el correo y publica la frase entera del original, no la que
 * escribió la IA: una cita cortada puede perder un «no».
 *
 * TRAMPA: el correo repite nuestra carta, con la cédula y el domicilio de quien firma. `replyText` la
 * corta y `redact` borra los datos personales. Las dos corren antes de la IA y antes de guardar.
 */
import { addBusinessDays, REQUEST_DAYS, uruguayClock } from "./deadline";
import type { RequestPurchase } from "./select";
import type { OwnerAction, RequestStatus } from "./state";

export const REPLY_KINDS = ["acuse", "prorroga", "respondio", "nego", "derivo", "sin-leer"] as const;
/** `sin-leer`: no se pudo comprobar qué dice. Lo resuelve el dueño. */
export type ReplyKind = (typeof REPLY_KINDS)[number];

/** Por qué el precio es ese, según el organismo. */
export const REPLY_CAUSES = ["error-carga", "producto-distinto", "incluye-otros", "urgencia", "proveedor-unico", "precio-confirmado"] as const;
export type ReplyCause = (typeof REPLY_CAUSES)[number];

/** Las causas que quitan la compra de «sin explicación». Las demás se muestran y la dejan. */
const EXPLAINS: readonly ReplyCause[] = ["error-carga", "producto-distinto", "incluye-otros"];
export const explainsPrice = (cause: ReplyCause): boolean => EXPLAINS.includes(cause);

export interface ReplyFinding {
  compraId: string;
  releaseId: string;
  /** La huella del hallazgo: `anomalies.dataVersion`. */
  anomalyId: string;
  item: string;
  cause: ReplyCause;
  /** Textual, del correo o de un adjunto. */
  quote: string;
}

export interface RequestReply {
  at: Date;
  /** Sólo el dominio. */
  from: string;
  kind: ReplyKind;
  attachments: number;
  /** Adjuntos que el sistema no pudo leer. */
  unread: number;
  findings: ReplyFinding[];
  model?: string | undefined;
  /** El dueño recibió el aviso. Sin esto, nada se publica. */
  notifiedAt?: Date | undefined;
  visibleAt?: Date | undefined;
  /** El dueño frenó la publicación. */
  heldAt?: Date | undefined;
}

export const replyIsVisible = (r: RequestReply, now: Date): boolean => !!r.visibleAt && r.visibleAt <= now && !r.heldAt;

export function visibleFindings(r: { replies?: RequestReply[] | undefined }, now: Date): (ReplyFinding & { at: Date })[] {
  return (r.replies ?? []).filter(x => replyIsVisible(x, now)).flatMap(x => x.findings.map(f => ({ ...f, at: x.at })));
}

/** La acción del dueño que equivale a cada respuesta. */
const ACTIONS: Partial<Record<ReplyKind, OwnerAction>> = { prorroga: "extended", respondio: "answered", nego: "denied", derivo: "redirected" };
export const replyAction = (kind: ReplyKind): OwnerAction | null => ACTIONS[kind] ?? null;

/**
 * El estado que ve el público. «Negó» y «derivó» esperan a que pase el aviso al dueño. Hasta entonces
 * dice «contestó», que es cierto en los dos casos.
 */
export function publicStatus(r: { status: RequestStatus; replies?: RequestReply[] | undefined }, now: Date): RequestStatus {
  if (r.status !== "denied" && r.status !== "redirected") return r.status;
  const source = (r.replies ?? []).filter(x => replyAction(x.kind) === r.status).at(-1);
  return source && !source.heldAt && !replyIsVisible(source, now) ? "answered" : r.status;
}

/** Una prórroga abre otro plazo: la nota anterior deja de valer. */
export function extensionPatch(dueAt: string | undefined, now: Date) {
  return {
    dueAt: addBusinessDays(dueAt ?? uruguayClock(now).day, REQUEST_DAYS), extendedAt: now, expiredAt: undefined, overdueNoticeAt: undefined, overdueReason: undefined,
    noteAfter: undefined, notePurchases: undefined, noteAt: undefined, noteHeldAt: undefined, mailGap: undefined, mailWarned: undefined,
  };
}

const fold = (text: string): string => text.normalize("NFD").replace(/[\u0300-\u036F]/g, "").toLowerCase();

interface Word { word: string; start: number; end: number }

/** Quita los espacios de fin de línea y deja un renglón vacío: miles seguidos vuelven lentas las búsquedas. */
const squeeze = (text: string): string => text.replace(/\r\n?/g, "\n").split("\n").map(line => line.trimEnd()).join("\n").replace(/\n{3,}/g, "\n\n");

/** Las palabras con su lugar en el texto. Una cita se compara así, sin signos ni saltos de línea. */
function wordsOf(text: string): Word[] {
  const words: Word[] = [];
  let open: Word | null = null;
  for (let i = 0; i < text.length; i++) {
    const c = fold(text[i]!).replace(/[^a-z0-9]/g, "");
    if (!c) open = null;
    else if (open) {
      open.word += c;
      open.end = i + 1;
    }
    else words.push(open = { word: c, start: i, end: i + 1 });
  }
  return words;
}
export const plain = (text: string): string => wordsOf(text.normalize("NFC")).map(w => w.word).join(" ");
const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Dónde empieza el mensaje citado, en los clientes de correo que usan los organismos.
 *
 * TRAMPA: una respuesta también empieza con «El precio…». La línea «El lun… escribió:» no cruza un
 * renglón vacío ni otra línea que empiece igual.
 */
const QUOTED = [
  /^[ \t]*-{2,}\s*(mensaje original|original message|forwarded message|mensaje reenviado)/im,
  /^[ \t]*El (?:(?!\n[ \t]*\n|\n[ \t]*El )[^]){5,200}?escribi[oó]:[ \t]*$/im,
  /^[ \t]*On (?:(?!\n[ \t]*\n|\n[ \t]*On )[^]){5,200}?wrote:[ \t]*$/im,
  /^\s*\*?(De|From):\*? .+\n(?:.*\n){0,4}?\s*\*?(Enviado|Enviado el|Sent|Fecha|Date|Para|To):/im,
];

/** Lo que escribió el organismo, sin el mensaje que contesta. */
export function replyText(text: string): string {
  const clean = squeeze(text);
  const cut = Math.min(...QUOTED.map(q => clean.search(q)).map(i => (i < 0 ? clean.length : i)));
  return clean.slice(0, cut).split("\n").filter(line => !/^\s*>/.test(line)).join("\n").trim();
}

const HIDDEN = "[dato personal]";
/** Palabras de una dirección que no dicen de quién es. */
const COMMON = /^(calle|avenida|avda|av|bulevar|bvar|boulevard|camino|cno|ruta|km|pasaje|esquina|esq|entre|casi|apto|apartamento|barrio|departamento|kilometro|solar|manzana|montevideo|canelones|maldonado|uruguay)$/;

/** Un número con o sin punto de miles. */
const looseNumber = (digits: string): string => `(?<!\\d)${[...digits].join("[.,]?")}(?!\\d)`;

/**
 * La calle y el número, como los escriba quien los copia: «Falsa N.º 123», «Falsa 123/4».
 *
 * Exige hasta el primer número que tenga un nombre adelante. Lo que sigue se borra si también está.
 */
function streetPattern(address: string): RegExp | null {
  const words = (address.split(",")[0]!.normalize("NFC").replace(/\bs\s*\/\s*n\b/gi, "").match(/\p{L}+|\d+/gu) ?? []).filter(w => !COMMON.test(fold(w)));
  if (!words.length) return null;
  const isNumber = (w: string) => /^\d/.test(w);
  const number = words.findIndex((w, i) => i > 0 && isNumber(w));
  const needed = number < 0 ? words.length : number + 1;
  const loose = (w: string) => (isNumber(w) ? looseNumber(w) : `(?<!\\p{L})${looseWord(w)}(?!\\p{L})`);
  const gap = "[^\\d\\n]{0,15}\\s*";
  const rest = words.slice(needed).reduceRight((tail, w) => `(?:${gap}${loose(w)}${tail})?`, "");
  return new RegExp(words.slice(0, needed).map(loose).join(gap) + rest, "giu");
}

/** Queda en el texto una palabra del nombre o de la dirección de quien firma. */
export function namesOwner(text: string, identity: Record<string, string>): boolean {
  const own = plain(`${identity.name ?? ""} ${identity.address ?? ""}`).split(" ").filter(w => w.length > 3 && !COMMON.test(w));
  const said = new Set(plain(text).split(" "));
  return own.some(w => said.has(w));
}

/** Borra la identidad de quien firma y todo documento, correo o teléfono de una persona. */
export function redact(text: string, identity: Record<string, string>): string {
  const { name = "", ...rest } = identity;
  const digits = (identity.idNumber ?? "").replace(/\D/g, "");
  const values = [name, ...Object.values(rest)].filter(v => v.trim().length > 3).sort((a, b) => b.length - a.length);
  const words = name.split(/\s+/).filter(w => w.length > 3);
  let out = text.normalize("NFC");
  for (const v of values) out = out.replace(new RegExp(v.trim().split(/\s+/).map(looseWord).join("[\\s,]+"), "gi"), HIDDEN);
  const street = streetPattern(identity.address ?? "");
  if (street) out = out.replace(street, HIDDEN);
  // El kilómetro o el código postal ubican la casa aunque falte la calle.
  for (const n of (identity.address ?? "").match(/\d{5,}/g) ?? []) out = out.replace(new RegExp(looseNumber(n), "g"), HIDDEN);
  // Una resolución repite el domicilio de quien pide.
  out = out.replace(/(domicili(?:o|ado|ada)\b[^;]{0,20}?\ben\b)[^;]{0,100}/gi, `$1 ${HIDDEN}`);
  if (digits.length > 5) out = out.replace(new RegExp([...digits].join("[.\\-\\s]?"), "g"), HIDDEN);
  for (const w of words) out = out.replace(new RegExp(`(?<!\\p{L})${looseWord(w)}(?!\\p{L})`, "giu"), HIDDEN);
  return out
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, HIDDEN)
    .replace(/(?<![\d.])\d\.?\d{3}\.?\d{3}\s?-\s?\d(?!\d)/g, HIDDEN)
    .replace(/((?:tel(?:[eé]fono)?|cel(?:ular)?|m[oó]vil|whatsapp)[s.:]*\s*)\+?[\d\s().-]{7,}\d/gi, `$1${HIDDEN}`);
}

/** Una palabra con o sin tildes. */
function looseWord(word: string): string {
  const vowels: Record<string, string> = { a: "[aá]", e: "[eé]", i: "[ií]", o: "[oó]", u: "[uúü]", n: "[nñ]" };
  return [...fold(word)].map(c => vowels[c] ?? escape(c)).join("");
}

/** Lo que devuelve la IA. Nada de esto se usa sin `verifyReading`. */
export interface RawReading {
  kind?: string | undefined;
  kindQuote?: string | undefined;
  findings?: { compraId?: string | undefined; item?: number | null | undefined; cause?: string | undefined; quote?: string | undefined }[] | undefined;
}

const QUOTE_MIN = 20;
/** Una frase más larga no se publica. Cortarla puede cambiar lo que dice. */
const QUOTE_MAX = 800;
/**
 * El fin de una frase, o el saludo a quien firma.
 *
 * TRAMPA: un corte de más puede quitarle el «No» a la cita, y uno de menos sólo la alarga. Ante la duda no
 * corta: ni después de una abreviatura («Sr.», «Nro.»), ni antes de un número, ni dentro de una lista.
 */
const ABBREVIATION = "(?:\\p{L}|\\p{Lu}\\p{L}{1,4}|sr|sra|sres|dr|dra|ing|cr|cra|arq|esc|lic|nro|nros|no|núm|num|art|arts|res|exp|expte|inc|lit|lic|pág|pag|aprox|ref|cód|cod|cant|unid|máx|mín)";
const LIST_ITEM = "[ \\t]*(?:[-•*–·]|\\(?(?:\\d{1,2}|\\p{L})[.)])";
const STOP = new RegExp([
  `(?<!(?<!\\p{L})${ABBREVIATION})\\.(?=\\s+[\\p{Lu}"«(\\[]|\\s*$)(?!\\s*\\n${LIST_ITEM})`,
  `[;!?](?=\\s+[\\p{Lu}"«(\\[]|\\s*$)(?!\\s*\\n${LIST_ITEM})`,
  `(?<!:[ \\t]*)\\n[ \\t]*\\n(?!\\s*${LIST_ITEM})`,
  "\\[dato personal\\][^\\n]{0,20}[:,][ \\t]*\\n",
].join("|"), "gu");

/** Encuentra una cita y devuelve la frase entera del original, o `null` si no está o es de nuestra carta. */
function quoteFinder(text: string, letterText: string): (quote: string | undefined) => string | null {
  const words = wordsOf(text);
  const source = ` ${words.map(w => w.word).join(" ")} `;
  const letter = ` ${plain(letterText)} `;
  const stops = [...text.matchAll(STOP)].map(m => m.index + m[0].length);
  return (quote) => {
    const q = plain(quote ?? "");
    const at = q.length < QUOTE_MIN || letter.includes(` ${q} `) ? -1 : source.indexOf(` ${q} `);
    if (at < 0) return null;
    const first = source.slice(0, at + 1).split(" ").length - 2;
    const { start } = words[first]!;
    const { end } = words[first + q.split(" ").length - 1]!;
    const from = stops.filter(s => s <= start).at(-1) ?? 0;
    const to = stops.find(s => s >= end) ?? text.length;
    return text.slice(from, to).replace(/\s+/g, " ").trim();
  };
}

/** El tipo y los hallazgos que tienen su cita en `source`. Sin una cita para el tipo, `sin-leer`. */
export function verifyReading(raw: RawReading, source: string, letterText: string, purchases: readonly RequestPurchase[]): Pick<RequestReply, "kind" | "findings"> {
  const find = quoteFinder(squeeze(source), letterText);
  const kind = REPLY_KINDS.find(k => k === raw.kind);
  if (!kind || !find(raw.kindQuote)) return { kind: "sin-leer", findings: [] };

  const findings = new Map<string, ReplyFinding>();
  for (const f of kind === "respondio" ? raw.findings ?? [] : []) {
    const purchase = purchases.find(p => p.compraId === String(f.compraId ?? "").trim());
    const cause = REPLY_CAUSES.find(c => c === f.cause);
    // Con varios artículos, la IA tiene que decir de cuál habla.
    const item = purchase && (purchase.items.length === 1 ? purchase.items[0] : purchase.items[(f.item ?? 0) - 1]);
    const quote = find(f.quote);
    if (!purchase || !cause || !item || !quote || quote.length > QUOTE_MAX || quote.includes(HIDDEN)) continue;
    findings.set(item.anomalyId, { compraId: purchase.compraId, releaseId: purchase.releaseId, anomalyId: item.anomalyId, item: item.description, cause, quote });
  }
  return { kind, findings: [...findings.values()] };
}

/** El número de una compra del pedido aparece en el texto. */
export function namesPurchase(text: string, purchases: readonly { compraId: string }[]): boolean {
  return purchases.some(p => new RegExp(`(?<!\\d)${escape(p.compraId)}(?!\\d)`).test(text));
}
