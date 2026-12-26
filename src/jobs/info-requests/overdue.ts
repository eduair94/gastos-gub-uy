/**
 * El buzón de cada pedido enviado, y la nota cuando vence sin respuesta.
 *
 * REGLA: la nota sale sola sólo si el buzón se leyó durante todo el plazo, sin mensajes pendientes, y otra
 * vez al avisar y al publicar. Ante cualquier duda, pregunta el job y decide el dueño.
 *
 * TRAMPA: Gmail borra spam y papelera a los 30 días. Por eso el buzón se lee cada día desde el envío y el
 * último mensaje queda en la base.
 */
import { isSendingHour, nextSendSlot, uruguayClock } from "../../../shared/info-requests/deadline";
import { mergePurchases, type RequestPurchase } from "../../../shared/info-requests/select";
import { pendingMail, type SeenMail } from "../../../shared/info-requests/state";
import { deliverNotice, type Deps, failIfLost, letterId, mustNotify, type RequestPatch, requireLinks, type StoredRequest } from "./run";

const HOUR_MS = 3_600_000;
/** Menos que los 30 días de Gmail, con margen para un mensaje que ya llevaba días. */
const MAX_GAP_MS = 20 * 24 * HOUR_MS;
/** Con una nota publicada, el dueño se entera de que el buzón no se lee pasado este rato. */
const UNREAD_MS = 48 * HOUR_MS;

const UNREADABLE = "no pude revisar tu Gmail";
const GAP = "pasé más de 20 días sin poder leer tu Gmail y pudo borrarse una respuesta";
const dayOf = (at: Date): string => uruguayClock(at).day.split("-").reverse().join("/");
function describeMail(messages: SeenMail[]): string {
  const list = messages.map(m => `${m.from} el ${dayOf(m.at)}${m.hidden ? " (en spam o papelera)" : ""}`).join("; ");
  return messages.length === 1 ? `llegó un mensaje de ${list}` : `llegaron ${messages.length} mensajes: ${list}`;
}

/** Lo que el buzón deja sin resolver. Un mensaje no tapa los días sin lectura: el dueño ve las dos cosas. */
function mailDoubt(r: StoredRequest): string | null {
  const pending = pendingMail(r);
  return [...(pending.length ? [describeMail(pending)] : []), ...(r.mailGap ? [GAP] : [])].join(". Además, ") || null;
}

/** Hay un mensaje sin decidir que el dueño todavía no conoce. */
const hasNewMail = (r: StoredRequest): boolean => pendingMail(r).some(m => !r.mailNotifiedAt || m.at > r.mailNotifiedAt);

/** Lo leído hoy más lo guardado: Gmail pudo borrar un mensaje, o el dueño moverlo de spam. */
function mergeMail(before: SeenMail[] = [], now: SeenMail[]): SeenMail[] | undefined {
  const all = [...new Map([...before, ...now].map(m => [`${m.from} ${m.at.getTime()}`, m])).values()];
  return all.length ? all : undefined;
}

/** Escribe sólo si el dueño no cambió el estado ni el plazo mientras corría el job. */
const save = (d: Deps, r: StoredRequest, patch: RequestPatch): Promise<boolean> => d.store.update(r.id, r.status, patch, r.dueAt);

/** Lee el buzón y guarda lo que encontró. `null` si el dueño cambió el pedido en el medio. */
async function readMail(d: Deps, r: StoredRequest): Promise<{ r: StoredRequest; readable: boolean } | null> {
  const since = r.sendingAt ?? r.sentAt!;
  const finding = await d.mailbox.findReply({ messageId: letterId(r.id), address: r.address ?? "", compraIds: r.purchases.map(p => p.compraId) }, since);
  if (finding.state === "unreadable") {
    d.log(`no pude revisar el buzón por el pedido ${r.id}`);
    return { r, readable: false };
  }
  const now = d.now();
  const patch: RequestPatch = { mailCheckedAt: now, mail: mergeMail(r.mail, finding.messages) };
  if (now.getTime() - (r.mailCheckedAt ?? since).getTime() > MAX_GAP_MS) patch.mailGap = true;
  if (r.mailWarned === "unread") patch.mailWarned = undefined;
  return await save(d, r, patch) ? { r: { ...r, ...patch }, readable: true } : null;
}

/** Lo que HOY sigue sin explicación, con la diferencia de hoy. */
async function openPurchases(d: Deps): Promise<(r: StoredRequest) => RequestPurchase[]> {
  const candidates = await d.collect();
  return (r) => {
    const asked = new Set(r.purchases.flatMap(p => p.items.map(i => i.anomalyId)));
    return mergePurchases(candidates.filter(c => c.purchase.items.every(i => asked.has(i.anomalyId)))).map(c => c.purchase);
  };
}

const itemsOf = (purchases: RequestPurchase[] = []): string => purchases.flatMap(p => p.items.map(i => i.anomalyId)).sort().join();

function doubt(r: StoredRequest, readable: boolean, open: RequestPurchase[]): string | null {
  const mail = mailDoubt(r);
  if (mail) return mail;
  if (!readable) return UNREADABLE;
  return open.length ? null : "las compras ya no cumplen el filtro de precio";
}

async function askOwner(d: Deps, r: StoredRequest, reason: string, open: RequestPurchase[], lost: string[]): Promise<void> {
  // Pregunta una vez. Sólo un mensaje nuevo repite la pregunta.
  if (r.overdueNoticeAt && !hasNewMail(r)) return;
  await requireLinks(d);
  const patch: RequestPatch = {
    overdueNoticeAt: d.now(), overdueReason: reason, noteAfter: undefined, notePurchases: open.length ? open : undefined,
    mailNotifiedAt: pendingMail(r).at(-1)?.at ?? r.mailNotifiedAt,
  };
  if (await mustNotify(d, "due", { ...r, ...patch }, lost)) await save(d, r, patch);
}

async function announce(d: Deps, r: StoredRequest, notePurchases: RequestPurchase[], lost: string[]): Promise<void> {
  await requireLinks(d);
  const patch: RequestPatch = { noteAfter: nextSendSlot(d.now()), notePurchases, overdueNoticeAt: undefined, overdueReason: undefined };
  if (await mustNotify(d, "unanswered", { ...r, ...patch }, lost)) await save(d, r, patch);
}

/** Los vencidos: preguntar, avisar con 24 horas o publicar. */
export async function reviewOverdue(d: Deps): Promise<number> {
  const late = await d.store.pastDue(uruguayClock(d.now()).day);
  if (!late.length) return 0;
  const openOf = await openPurchases(d);
  const lost: string[] = [];
  let published = 0;
  for (const row of late) {
    // Con la nota anunciada, no hay nada que decidir hasta que se cumplan las 24 horas.
    if (row.noteAfter && (row.noteAfter > d.now() || !isSendingHour(d.now()))) continue;
    const mail = await readMail(d, row);
    if (!mail) continue;
    let { r } = mail;
    const open = openOf(r);
    // El Estado corrigió algo. Lo que vio el dueño ya no vale: se borra antes de preguntar o avisar de
    // nuevo, para que un enlace viejo no publique un precio corregido.
    if ((r.noteAfter || r.overdueNoticeAt) && itemsOf(r.notePurchases) !== itemsOf(open)) {
      const reset: RequestPatch = { notePurchases: undefined, noteAfter: undefined, overdueNoticeAt: undefined };
      if (!await save(d, r, reset)) continue;
      r = { ...r, ...reset };
    }
    const reason = doubt(r, mail.readable, open);
    if (reason) {
      await askOwner(d, r, reason, open, lost);
      continue;
    }
    if (!r.noteAfter) {
      await announce(d, r, open, lost);
      continue;
    }
    const noteAt = d.now();
    if (!await d.store.publish(r.id, noteAt)) continue; // la frenó el dueño
    published++;
    d.log(`nota publicada: ${r.authorityName} no respondió el pedido ${r.id}`);
    await deliverNotice(d, { ...r, status: "overdue", noteAt, noticeDue: "published" }, lost);
  }
  failIfLost(lost);
  return published;
}

/** Una vez por día: los pedidos en plazo y las notas publicadas. Cada mensaje nuevo se avisa una vez. */
export async function watchMail(d: Deps): Promise<number> {
  const lost: string[] = [];
  let found = 0;
  for (const row of await d.store.watching(uruguayClock(d.now()).day)) {
    const mail = await readMail(d, row);
    if (!mail) continue;
    const { r } = mail;
    if (hasNewMail(r)) {
      found++;
      const patch: RequestPatch = { mailNotifiedAt: pendingMail(r).at(-1)!.at, ...(r.mailGap ? { mailWarned: "gap" } : {}) };
      if (await mustNotify(d, "mail", { ...r, overdueReason: mailDoubt(r)! }, lost)) await save(d, r, patch);
    }
    else if (r.status === "overdue") {
      const blind = !mail.readable && d.now().getTime() - (r.mailCheckedAt ?? r.noteAt!).getTime() > UNREAD_MS;
      const problem = r.mailGap ? "gap" : blind ? "unread" : undefined;
      if (!problem || r.mailWarned === problem) continue;
      if (await mustNotify(d, "mail", { ...r, overdueReason: mailDoubt(r) ?? UNREADABLE }, lost)) await save(d, r, { mailWarned: problem });
    }
  }
  failIfLost(lost);
  return found;
}
