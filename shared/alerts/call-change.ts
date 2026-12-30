/**
 * Qué cambió en un llamado que alguien sigue. Puro.
 *
 * Seguir es guardar el llamado. `saved_calls.seen` tiene el estado que la persona ya conoce.
 */
import type { IOpenCall, OpenCallStatus } from "../types/monitor";
import { sourceClock } from "../utils/deadline";

export type CallEnding = "awarded" | "cancelled" | "closed";

export interface CallSnapshot {
  status: OpenCallStatus;
  endDate?: Date | undefined;
  documents: string[];
}

/** Las fechas llegan como texto cuando el cambio pasa por la API. */
export interface CallChange {
  deadline?: { from?: Date | string | undefined; to: Date | string } | undefined;
  /** Los títulos de los primeros documentos nuevos y cuántos hay en total. */
  documents?: { titles: string[]; count: number } | undefined;
  ended?: CallEnding | undefined;
}

type WatchedCall = Pick<IOpenCall, "status" | "tenderPeriod" | "documents">;

/** Un llamado en estos estados ya no cambia. */
export const FINAL_STATUSES: OpenCallStatus[] = ["awarded", "cancelled"];
const LIVE: OpenCallStatus[] = ["open", "clarification", "amended"];
const MAX_TITLES = 3;

/** El feed publica el mismo archivo por http y por https. */
const documentKey = (url: string): string => url.replace(/^https?:\/\//i, "");

/** Con `seen`, conserva los documentos ya vistos: uno que falta en una lectura y vuelve no es nuevo. */
export function snapshotOf(call: WatchedCall, seen?: CallSnapshot): CallSnapshot {
  const documents = (call.documents ?? []).map((d) => documentKey(d.url));
  return {
    status: call.status,
    endDate: call.tenderPeriod?.endDate,
    documents: [...new Set([...(seen?.documents ?? []), ...documents])].sort(),
  };
}

/** `null` si no hay nada que avisar. Un llamado que llegó a su plazo no cambió. */
export function callChange(seen: CallSnapshot, call: WatchedCall, now: Date): CallChange | null {
  const change: CallChange = {};
  const endDate = call.tenderPeriod?.endDate;
  const inTime = endDate !== undefined && endDate >= sourceClock(now);

  if (call.status !== seen.status && !FINAL_STATUSES.includes(seen.status)) {
    if (call.status === "awarded" || call.status === "cancelled") change.ended = call.status;
    else if (call.status === "closed" && LIVE.includes(seen.status) && inTime) change.ended = "closed";
  }
  if (LIVE.includes(call.status)) {
    if (endDate && endDate.getTime() !== seen.endDate?.getTime()) change.deadline = { from: seen.endDate, to: endDate };
    const known = new Set(seen.documents);
    const added = new Map((call.documents ?? []).filter((d) => !known.has(documentKey(d.url))).map((d) => [documentKey(d.url), d]));
    if (added.size) {
      const titles = [...added.values()].flatMap((d) => d.title?.trim() || []).slice(0, MAX_TITLES);
      change.documents = { titles, count: added.size };
    }
  }
  return Object.keys(change).length ? change : null;
}

/** El mismo estado da la misma marca: una corrida repetida no avisa dos veces. */
export function snapshotMark(snapshot: CallSnapshot): string {
  const text = [snapshot.status, snapshot.endDate?.toISOString() ?? "", ...snapshot.documents].join("|");
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return `${hash.toString(36)}${text.length.toString(36)}`;
}

function when(date: Date | string, locale: "es" | "en"): string {
  // La fuente escribe la hora de Uruguay con «Z»: ver shared/utils/deadline.ts.
  return new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "es-UY", {
    day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "UTC",
  }).format(new Date(date));
}

/** El cambio en frases, una por hecho. Sirve al correo, al aviso del teléfono, a Telegram y a la bandeja. */
export function changeLines(change: CallChange, locale: "es" | "en" = "es"): string[] {
  const en = locale === "en";
  const lines: string[] = [];
  // La resolución también puede declarar desierto el llamado: el estado no dice cuál de las dos es.
  if (change.ended === "awarded") lines.push(en ? "The outcome of the call was published." : "Se publicó la resolución del llamado.");
  if (change.ended === "cancelled") lines.push(en ? "The call was cancelled." : "El llamado se dejó sin efecto.");
  if (change.ended === "closed") lines.push(en ? "The call closed before its deadline." : "El llamado cerró antes del plazo.");
  if (change.deadline) {
    const { from, to } = change.deadline;
    const next = when(to, locale);
    if (from) lines.push(en ? `New deadline: ${next}. It was ${when(from, locale)}.` : `Nuevo plazo: ${next}. Antes era ${when(from, locale)}.`);
    else lines.push(en ? `Deadline published: ${next}.` : `Plazo publicado: ${next}.`);
  }
  if (change.documents) {
    const { titles, count } = change.documents;
    const rest = count - titles.length;
    const names = titles.length ? `: ${titles.join(", ")}${rest > 0 ? (en ? ` and ${rest} more` : ` y ${rest} más`) : ""}` : "";
    lines.push(en
      ? `${count} new document${count === 1 ? "" : "s"}${names}.`
      : `${count} documento${count === 1 ? " nuevo" : "s nuevos"}${names}.`);
  }
  return lines;
}
