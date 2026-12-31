/**
 * La respuesta de un organismo a un pedido: qué dijo y qué se publica.
 *
 * REGLA: la IA clasifica, pero no redacta. El sitio publica una causa de lista cerrada y una cita
 * textual. `verifyReading` descarta toda cita que no esté en el correo del organismo.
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
    dueAt: addBusinessDays(dueAt ?? uruguayClock(now).day, REQUEST_DAYS), extendedAt: now, overdueNoticeAt: undefined, overdueReason: undefined,
    noteAfter: undefined, notePurchases: undefined, noteAt: undefined, noteHeldAt: undefined, mailGap: undefined, mailWarned: undefined,
  };
}

const fold = (text: string): string => text.normalize("NFD").replace(/[\u0300-\u036F]/g, "").toLowerCase();
/** Sólo letras y números, para comparar una cita sin que importen los saltos de línea. */
const plain = (text: string): string => fold(text).replace(/[^a-z0-9]+/g, " ").trim();
const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Dónde empieza el mensaje citado, en los clientes de correo que usan los organismos. */
const QUOTED = [
  /^\s*-{2,}\s*(mensaje original|original message|forwarded message|mensaje reenviado)/im,
  /^\s*El .{5,200}escribi[oó]:\s*$/ims,
  /^\s*On .{5,200}wrote:\s*$/ims,
  /^\s*\*?(De|From):\*? .+\n(?:.*\n){0,4}?\s*\*?(Enviado|Enviado el|Sent|Fecha|Date|Para|To):/im,
];

/** Lo que escribió el organismo, sin el mensaje que contesta. */
export function replyText(text: string): string {
  const clean = text.replace(/\r\n?/g, "\n");
  const cut = Math.min(...QUOTED.map(q => clean.search(q)).map(i => (i < 0 ? clean.length : i)));
  return clean.slice(0, cut).split("\n").filter(line => !/^\s*>/.test(line)).join("\n").trim();
}

const HIDDEN = "[dato personal]";

/** Borra la identidad de quien firma y todo documento, correo o teléfono de una persona. */
export function redact(text: string, identity: Record<string, string>): string {
  const { name = "", ...rest } = identity;
  const digits = (identity.idNumber ?? "").replace(/\D/g, "");
  const values = [name, ...Object.values(rest)].filter(v => v.trim().length > 3).sort((a, b) => b.length - a.length);
  const words = name.split(/\s+/).filter(w => w.length > 3);
  let out = text.normalize("NFC");
  for (const v of values) out = out.replace(new RegExp(v.trim().split(/\s+/).map(looseWord).join("[\\s,]+"), "gi"), HIDDEN);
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
const QUOTE_MAX = 500;

/** La cita está en el texto del organismo y no viene de nuestra carta. */
function isQuoted(quote: string | undefined, source: string, letter: string): quote is string {
  const q = plain(quote ?? "");
  return q.length >= QUOTE_MIN && ` ${source} `.includes(` ${q} `) && !letter.includes(q);
}

/** El tipo y los hallazgos que tienen su cita en el texto. Sin una cita para el tipo, `sin-leer`. */
export function verifyReading(raw: RawReading, text: string, letterBody: string, purchases: readonly RequestPurchase[]): Pick<RequestReply, "kind" | "findings"> {
  const source = plain(text);
  const letter = plain(letterBody);
  const kind = REPLY_KINDS.find(k => k === raw.kind);
  if (!kind || !isQuoted(raw.kindQuote, source, letter)) return { kind: "sin-leer", findings: [] };

  const findings = new Map<string, ReplyFinding>();
  for (const f of kind === "respondio" ? raw.findings ?? [] : []) {
    const purchase = purchases.find(p => p.compraId === String(f.compraId ?? "").trim());
    const cause = REPLY_CAUSES.find(c => c === f.cause);
    // Con varios artículos, la IA tiene que decir de cuál habla.
    const item = purchase && (purchase.items.length === 1 ? purchase.items[0] : purchase.items[(f.item ?? 0) - 1]);
    if (!purchase || !cause || !item || !isQuoted(f.quote, source, letter)) continue;
    const quote = f.quote.replace(/\s+/g, " ").trim();
    if (quote.length > QUOTE_MAX || quote.includes(HIDDEN)) continue;
    findings.set(item.anomalyId, { compraId: purchase.compraId, releaseId: purchase.releaseId, anomalyId: item.anomalyId, item: item.description, cause, quote });
  }
  return { kind, findings: [...findings.values()] };
}

/** El número de una compra del pedido aparece en el texto. */
export function namesPurchase(text: string, purchases: readonly { compraId: string }[]): boolean {
  return purchases.some(p => new RegExp(`(?<!\\d)${escape(p.compraId)}(?!\\d)`).test(text));
}
