/**
 * Los pasos de un pedido de información: elegir, avisar al dueño, enviar y recordar el plazo.
 *
 * Sin Mongoose ni SMTP: todo entra por `Deps`, y los tests corren con una base en memoria.
 *
 * REGLA: un pedido sale una sola vez. `scheduled` → `sending` es una escritura atómica. Después de
 * ese paso, todo lo que no sea un sí o un no del servidor queda en `uncertain` y no se reintenta.
 */
import { buildAnomalyRequest } from "../../../shared/info-request";
import type { RequestAuthority } from "../../../shared/info-requests/authorities";
import { addBusinessDays, isSendingHour, nextSendSlot, REQUEST_DAYS, uruguayClock } from "../../../shared/info-requests/deadline";
import { type Candidate, planRequests, type PriorRequest, type RequestPurchase } from "../../../shared/info-requests/select";
import type { RequestStatus } from "../../../shared/info-requests/state";
import type { IInfoRequest } from "../../../shared/models/info_request";
import { type OwnerIdentity, type OwnerMailer, type OwnerSendResult, signLetter } from "../../services/owner-mailer";

export type StoredRequest = IInfoRequest & { id: string };
export type NoticeKind = "scheduled" | "sent" | "problem" | "due";
/** Una clave con `undefined` borra el campo. */
export type RequestPatch = Partial<IInfoRequest>;

export interface RequestStore {
  prior(): Promise<PriorRequest[]>;
  /** Cuáles de estas compras ya están en un pedido, en cualquier estado. */
  asked(compraIds: string[]): Promise<Set<string>>;
  /** `false` si otra corrida ya pidió una de esas compras. */
  insert(request: IInfoRequest): Promise<boolean>;
  unnotified(): Promise<StoredRequest[]>;
  due(now: Date): Promise<StoredRequest[]>;
  stale(before: Date): Promise<StoredRequest[]>;
  pastDue(today: string): Promise<StoredRequest[]>;
  /** Atómica: escribe sólo si el pedido sigue en `from`. */
  update(id: string, from: RequestStatus, patch: RequestPatch): Promise<boolean>;
}

export interface Deps {
  now(): Date;
  authorities: Readonly<Record<string, RequestAuthority>>;
  identity: OwnerIdentity;
  letters: OwnerMailer;
  store: RequestStore;
  /** Los casos que HOY pasan el filtro. */
  collect(): Promise<Candidate[]>;
  notify(kind: NoticeKind, request: StoredRequest): Promise<boolean>;
  log(message: string): void;
}

/** Un envío dura segundos. Pasado este rato, el proceso murió en el medio. */
const STALE_MS = 30 * 60_000;

/** Un aviso perdido termina la corrida con error, y el cron lo reporta. */
async function mustNotify(d: Deps, kind: NoticeKind, r: StoredRequest, lost: string[]): Promise<boolean> {
  const ok = await d.notify(kind, r);
  if (!ok) lost.push(`${kind} ${r.id}`);
  return ok;
}
function failIfLost(lost: string[]): void {
  if (lost.length) throw new Error(`avisos sin entregar al dueño: ${lost.join(", ")}`);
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
  const lost: string[] = [];
  let notified = 0;
  for (const r of await d.store.unnotified()) {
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
    const patch: RequestPatch = { status: "uncertain", lastError: "el proceso se cortó durante el envío" };
    if (await d.store.update(r.id, "sending", patch)) await mustNotify(d, "problem", { ...r, ...patch }, lost);
  }
  failIfLost(lost);
  return stale.length;
}

/** Lo que queda del pedido después de aplicar otra vez el filtro. */
function stillOpen(r: StoredRequest, open: ReadonlySet<string>): RequestPurchase[] {
  return r.purchases
    .map(p => ({ ...p, items: p.items.filter(i => open.has(i.anomalyId)) }))
    .filter(p => p.items.length > 0);
}

export async function sendDue(d: Deps): Promise<number> {
  if (!isSendingHour(d.now())) return 0;
  const due = await d.store.due(d.now());
  if (!due.length) return 0;
  // Se prueba antes de tomar un pedido: una caída del buzón no deja ninguno en duda.
  if (!await d.letters.ready()) throw new Error("el buzón del dueño no responde: ningún pedido tomado");

  const open = new Set((await d.collect()).flatMap(c => c.purchase.items.map(i => i.anomalyId)));
  const lost: string[] = [];
  let sent = 0;
  for (const r of due) {
    const purchases = stillOpen(r, open);
    if (!purchases.length) {
      // Conserva las compras: el índice único no admite dos listas vacías.
      const patch: RequestPatch = { status: "cancelled", lastError: "las compras ya no cumplen el filtro" };
      if (await d.store.update(r.id, "scheduled", patch)) await mustNotify(d, "problem", { ...r, ...patch }, lost);
      continue;
    }

    const letter = buildAnomalyRequest(r.authorityName, purchases);
    const claim: RequestPatch = { status: "sending", sendingAt: d.now(), purchases, ...letter };
    if (!await d.store.update(r.id, "scheduled", claim)) continue; // lo canceló el dueño o lo tomó otra corrida

    const result: OwnerSendResult = await d.letters
      .send({ to: r.address!, subject: letter.title, text: signLetter(letter.body, d.identity), messageId: `<pedido-${r.id}@conlatuya.checkleaked.cc>` })
      .catch(() => ({ outcome: "unknown", code: "EXCEPTION" }) as const);

    const sentAt = d.now();
    const patch: RequestPatch = result.outcome === "sent"
      ? { status: "sent", sentAt, dueAt: addBusinessDays(uruguayClock(sentAt).day, REQUEST_DAYS) }
      : { status: result.outcome === "rejected" ? "failed" : "uncertain", lastError: result.code };
    await d.store.update(r.id, "sending", patch);
    d.log(`pedido ${r.id} a ${r.authorityName}: ${patch.status}`);
    if (patch.status === "sent") sent++;
    await mustNotify(d, patch.status === "sent" ? "sent" : "problem", { ...r, ...claim, ...patch }, lost);
  }
  failIfLost(lost);
  return sent;
}

/** Vencido el plazo, pregunta al dueño. No marca nada: un pedido rebotado no es un incumplimiento. */
export async function remindOverdue(d: Deps): Promise<number> {
  const lost: string[] = [];
  const late = await d.store.pastDue(uruguayClock(d.now()).day);
  for (const r of late) {
    if (await mustNotify(d, "due", r, lost)) await d.store.update(r.id, "sent", { overdueNoticeAt: d.now() });
  }
  failIfLost(lost);
  return late.length;
}
