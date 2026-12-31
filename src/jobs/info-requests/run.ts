/**
 * Los pasos de un pedido de información: elegir, avisar al dueño y enviar.
 * El vencimiento está en `overdue.ts`.
 *
 * Sin Mongoose ni SMTP: todo entra por `Deps`, y los tests corren con una base en memoria.
 *
 * REGLA: un pedido sale una sola vez. `scheduled` → `sending` es una escritura atómica. Después de
 * ese paso, todo lo que no sea un sí o un no del servidor queda en `uncertain` y no se reintenta.
 */
import { buildAnomalyRequest } from "../../../shared/info-request";
import type { RequestAuthority } from "../../../shared/info-requests/authorities";
import { addBusinessDays, isSendingHour, nextSendSlot, REQUEST_DAYS, uruguayClock } from "../../../shared/info-requests/deadline";
import type { ReplyFinding, RequestReply } from "../../../shared/info-requests/reply";
import { type Candidate, planRequests, type PriorRequest, type RequestPurchase } from "../../../shared/info-requests/select";
import type { RequestStatus } from "../../../shared/info-requests/state";
import type { IInfoRequest } from "../../../shared/models/info_request";
import type { LetterRef, OwnerMailbox, ReplyMail } from "../../services/owner-mailbox";
import { type OwnerIdentity, type OwnerMailer, type OwnerSendResult, signLetter } from "../../services/owner-mailer";

export type StoredRequest = IInfoRequest & { id: string };
export type NoticeKind = "scheduled" | "sent" | "problem" | "due" | "unanswered" | "published" | "mail" | "reply";
/** Una clave con `undefined` borra el campo. */
export type RequestPatch = Partial<IInfoRequest>;

export interface RequestStore {
  prior(): Promise<PriorRequest[]>;
  /** Cuáles de estas compras ya están en un pedido, en cualquier estado. */
  asked(compraIds: string[]): Promise<Set<string>>;
  /** `false` si otra corrida ya pidió una de esas compras. */
  insert(request: IInfoRequest): Promise<boolean>;
  unnotified(): Promise<StoredRequest[]>;
  /** Con un aviso al dueño sin entregar. */
  noticesDue(): Promise<StoredRequest[]>;
  due(now: Date): Promise<StoredRequest[]>;
  stale(before: Date): Promise<StoredRequest[]>;
  /** Vencidos sin respuesta, salvo los que el dueño frenó y los que no alcanzan para una nota. */
  pastDue(today: string): Promise<StoredRequest[]>;
  /** Atómica: publica la nota si pasaron las 24 horas y el dueño no la frenó. */
  publish(id: string, now: Date): Promise<boolean>;
  /** Los que se buscan en el buzón cada día: en plazo, o con la nota publicada. */
  watching(today: string): Promise<StoredRequest[]>;
  /** Los enviados que todavía pueden recibir una respuesta. */
  awaiting(since: Date): Promise<StoredRequest[]>;
  /** Con alguna respuesta leída. */
  replied(): Promise<StoredRequest[]>;
  /** Atómica: agrega una respuesta y cambia el estado, si el pedido sigue igual. */
  addReply(r: StoredRequest, reply: RequestReply, patch: RequestPatch): Promise<boolean>;
  /** Los mensajes que ya se leyeron como respuesta a otra carta al mismo organismo. */
  siblingReplies(r: StoredRequest): Promise<{ from: string; at: Date }[]>;
  /** Marca una respuesta como avisada. No toca un estado que cambió el dueño. */
  announceReply(id: string, at: Date, notifiedAt: Date, visibleAt: Date | undefined): Promise<void>;
  /** Deja en las anomalías estos hallazgos y ninguno más. Devuelve cuántas quedaron marcadas. */
  markAnomalies(findings: (ReplyFinding & { at: Date; requestId: string })[]): Promise<number>;
  /** Atómica: escribe sólo si el pedido sigue en `from` y, si se pasa `dueAt`, con ese plazo. */
  update(id: string, from: RequestStatus, patch: RequestPatch, dueAt?: string): Promise<boolean>;
}

export interface Deps {
  now(): Date;
  authorities: Readonly<Record<string, RequestAuthority>>;
  identity: OwnerIdentity;
  letters: OwnerMailer;
  mailbox: OwnerMailbox;
  store: RequestStore;
  /** Los casos que HOY pasan el filtro. */
  collect(): Promise<Candidate[]>;
  /** El sitio acepta los enlaces firmados. Sin esto, el dueño no puede cancelar. */
  linksWork(): Promise<boolean>;
  /** Lee un mensaje del organismo. `null` si no se puede atribuir a este pedido. Un error se reintenta. */
  readReply(mail: ReplyMail, request: StoredRequest): Promise<RequestReply | null>;
  notify(kind: NoticeKind, request: StoredRequest, reply?: RequestReply): Promise<boolean>;
  log(message: string): void;
}

/** Un envío dura segundos. Pasado este rato, el proceso murió en el medio. */
const STALE_MS = 30 * 60_000;

/** Un aviso perdido termina la corrida con error, y el cron lo reporta. */
export async function mustNotify(d: Deps, kind: NoticeKind, r: StoredRequest, lost: string[], reply?: RequestReply): Promise<boolean> {
  const ok = await d.notify(kind, r, reply);
  if (!ok) lost.push(`${kind} ${r.id}`);
  return ok;
}
export function failIfLost(lost: string[]): void {
  if (lost.length) throw new Error(`avisos sin entregar al dueño: ${lost.join(", ")}`);
}

/** Entrega el aviso anotado en `noticeDue` y borra la marca. Si falla, `retryNotices` lo repite. */
export async function deliverNotice(d: Deps, r: StoredRequest, lost: string[]): Promise<void> {
  if (await mustNotify(d, r.noticeDue!, r, lost)) await d.store.update(r.id, r.status, { noticeDue: undefined });
}

export async function retryNotices(d: Deps): Promise<number> {
  const lost: string[] = [];
  const pending = await d.store.noticesDue();
  for (const r of pending) await deliverNotice(d, r, lost);
  failIfLost(lost);
  return pending.length;
}

export async function requireLinks(d: Deps): Promise<void> {
  if (!await d.linksWork()) throw new Error("el sitio no acepta los enlaces del dueño (INFO_REQUESTS_LINK_SECRET, APP_BASE_URL): no se avisa ni se envía");
}

/** Lo que deja un pedido rebotado como recién creado. El aviso y las 24 horas empiezan de nuevo. */
export function releasePatch(address: string): RequestPatch {
  return {
    status: "scheduled", address, notifiedAt: undefined, sendAfter: undefined, sendingAt: undefined, sentAt: undefined,
    dueAt: undefined, extendedAt: undefined, expiredAt: undefined, overdueNoticeAt: undefined, noticeDue: undefined, lastError: undefined,
    overdueReason: undefined, noteAfter: undefined, notePurchases: undefined, noteAt: undefined, noteHeldAt: undefined,
    mail: undefined, mailCheckedAt: undefined, mailNotifiedAt: undefined,
    mailDismissedAt: undefined, mailWarned: undefined, mailGap: undefined, repliedAt: undefined, replies: undefined,
  };
}

/** Los pedidos que corresponde hacer hoy. No escribe. */
export async function planToday(d: Pick<Deps, "now" | "authorities" | "collect" | "store">): Promise<IInfoRequest[]> {
  const candidates = await d.collect();
  const asked = await d.store.asked(candidates.map(c => c.purchase.compraId));
  const fresh = candidates.filter(c => !asked.has(c.purchase.compraId));
  const now = d.now();
  return planRequests(fresh, await d.store.prior(), d.authorities, now).map(({ authorityKey, purchases }) => {
    const authority = d.authorities[authorityKey]!;
    return {
      authorityKey,
      authorityName: authority.name,
      channel: authority.channel,
      address: authority.address,
      purchases,
      ...buildAnomalyRequest(authority.name, purchases),
      status: "scheduled",
      createdAt: now,
    };
  });
}

export async function selectRequests(d: Deps): Promise<number> {
  let created = 0;
  for (const request of await planToday(d)) {
    if (await d.store.insert(request)) created++;
  }
  d.log(`pedidos nuevos: ${created}`);
  return created;
}

/** Avisa al dueño. Las 24 horas corren desde el aviso que sí llegó. */
export async function notifyPending(d: Deps): Promise<number> {
  const pending = await d.store.unnotified();
  if (!pending.length) return 0;
  await requireLinks(d);
  const lost: string[] = [];
  let notified = 0;
  for (const r of pending) {
    const notifiedAt = d.now();
    const patch = { notifiedAt, sendAfter: nextSendSlot(notifiedAt) };
    if (await mustNotify(d, "scheduled", { ...r, ...patch }, lost)) {
      await d.store.update(r.id, "scheduled", patch);
      notified++;
    }
  }
  failIfLost(lost);
  return notified;
}

/** Un pedido que quedó a mitad de camino: el proceso murió y no se sabe si salió. */
export async function closeStale(d: Deps): Promise<number> {
  const lost: string[] = [];
  const stale = await d.store.stale(new Date(d.now().getTime() - STALE_MS));
  for (const r of stale) {
    const patch: RequestPatch = { status: "uncertain", lastError: "el proceso se cortó durante el envío", noticeDue: "problem" };
    if (await d.store.update(r.id, "sending", patch)) await deliverNotice(d, { ...r, ...patch }, lost);
  }
  failIfLost(lost);
  return stale.length;
}

/** El `Message-ID` de la carta. El buzón la busca por acá. */
export const letterId = (id: string): string => `<pedido-${id}@conlatuya.checkleaked.cc>`;

/** Cómo reconoce el buzón la carta y su respuesta. */
export const letterRef = (r: StoredRequest): LetterRef =>
  ({ messageId: letterId(r.id), address: r.address ?? "", authority: r.authorityName, compraIds: r.purchases.map(p => p.compraId) });

/** Los hallazgos que HOY pasan el filtro, por huella. */
async function openFindings(d: Pick<Deps, "collect">): Promise<Set<string>> {
  return new Set((await d.collect()).flatMap(c => c.purchase.items.map(i => i.anomalyId)));
}

/** Lo que queda del pedido después de aplicar otra vez el filtro. */
function stillOpen(r: StoredRequest, open: ReadonlySet<string>): RequestPurchase[] {
  return r.purchases
    .map(p => ({ ...p, items: p.items.filter(i => open.has(i.anomalyId)) }))
    .filter(p => p.items.length > 0);
}

async function cancel(d: Deps, r: StoredRequest, reason: string, lost: string[]): Promise<void> {
  // Conserva las compras: el índice único no admite dos listas vacías.
  const patch: RequestPatch = { status: "cancelled", lastError: reason, noticeDue: "problem" };
  if (await d.store.update(r.id, "scheduled", patch)) await deliverNotice(d, { ...r, ...patch }, lost);
}

export async function sendDue(d: Deps): Promise<number> {
  if (!isSendingHour(d.now())) return 0;
  const due = await d.store.due(d.now());
  if (!due.length) return 0;
  await requireLinks(d);
  // Se prueba antes de tomar un pedido: una caída del buzón no deja ninguno en duda.
  if (!await d.letters.ready()) throw new Error("el buzón del dueño no responde: ningún pedido tomado");

  const open = await openFindings(d);
  const lost: string[] = [];
  let sent = 0;
  for (const r of due) {
    const authority = d.authorities[r.authorityKey];
    if (authority?.channel !== "email" || !authority.address) {
      await cancel(d, r, "el organismo ya no tiene un correo verificado", lost);
      continue;
    }
    if (authority.address !== r.address) {
      // El dueño aprobó otra dirección: recibe otro aviso y otras 24 horas.
      await d.store.update(r.id, "scheduled", releasePatch(authority.address));
      continue;
    }
    const purchases = stillOpen(r, open);
    if (!purchases.length) {
      await cancel(d, r, "las compras ya no cumplen el filtro", lost);
      continue;
    }

    const letter = buildAnomalyRequest(r.authorityName, purchases);
    const claim: RequestPatch = { status: "sending", sendingAt: d.now(), purchases, ...letter };
    if (!await d.store.update(r.id, "scheduled", claim)) continue; // lo canceló el dueño o lo tomó otra corrida

    const result: OwnerSendResult = await d.letters
      .send({ to: authority.address, subject: letter.title, text: signLetter(letter.body, d.identity), messageId: letterId(r.id) })
      .catch(() => ({ outcome: "unknown", code: "EXCEPTION" }) as const);

    const sentAt = d.now();
    const patch: RequestPatch = result.outcome === "sent"
      ? { status: "sent", sentAt, dueAt: addBusinessDays(uruguayClock(sentAt).day, REQUEST_DAYS), noticeDue: "sent" }
      : { status: result.outcome === "rejected" ? "failed" : "uncertain", lastError: result.code, noticeDue: "problem" };
    await d.store.update(r.id, "sending", patch);
    d.log(`pedido ${r.id} a ${r.authorityName}: ${patch.status}`);
    if (patch.status === "sent") sent++;
    await deliverNotice(d, { ...r, ...claim, ...patch }, lost);
  }
  failIfLost(lost);
  return sent;
}
