/**
 * Un pedido que venció sin respuesta: comprobar, avisar al dueño, esperar 24 horas y publicar la nota.
 *
 * REGLA: la nota sale sola sólo con dos lecturas limpias del buzón, una al avisar y otra al publicar.
 * Ante cualquier duda, pregunta el job y decide el dueño.
 */
import { isSendingHour, nextSendSlot, uruguayClock } from "../../../shared/info-requests/deadline";
import type { MailboxFinding } from "../../services/owner-mailbox";
import { deliverNotice, type Deps, failIfLost, letterId, mustNotify, openFindings, type RequestPatch, requireLinks, stillOpen, type StoredRequest } from "./run";

const letterOf = (r: StoredRequest) => ({ messageId: letterId(r.id), address: r.address ?? "", compraIds: r.purchases.map(p => p.compraId) });

const dayOf = (at: Date): string => uruguayClock(at).day.split("-").reverse().join("/");

function doubt(finding: MailboxFinding, open: string[]): string | null {
  if (finding.state === "found") return `llegó un mensaje de ${finding.from} el ${dayOf(finding.at)}`;
  if (finding.state === "unreadable") return "no pude revisar tu Gmail";
  return open.length ? null : "las compras ya no cumplen el filtro de precio";
}

async function askOwner(d: Deps, r: StoredRequest, reason: string, unreadable: boolean, lost: string[]): Promise<void> {
  // Una caída del buzón no repite la pregunta. Un mensaje nuevo sí.
  if (r.overdueNoticeAt && (unreadable || r.overdueReason === reason)) return;
  const patch: RequestPatch = { overdueNoticeAt: d.now(), overdueReason: reason, noteAfter: undefined };
  if (await mustNotify(d, "due", { ...r, ...patch }, lost)) await d.store.update(r.id, "sent", patch);
}

async function announce(d: Deps, r: StoredRequest, notePurchases: string[], lost: string[]): Promise<void> {
  await requireLinks(d);
  const patch: RequestPatch = { noteAfter: nextSendSlot(d.now()), notePurchases, overdueNoticeAt: undefined, overdueReason: undefined };
  if (await mustNotify(d, "unanswered", { ...r, ...patch }, lost)) await d.store.update(r.id, "sent", patch);
}

export async function reviewOverdue(d: Deps): Promise<number> {
  const late = await d.store.pastDue(uruguayClock(d.now()).day);
  if (!late.length) return 0;
  const findings = await openFindings(d);
  const lost: string[] = [];
  let published = 0;
  for (const r of late) {
    // Con la nota anunciada, no hay nada que decidir hasta que se cumplan las 24 horas.
    if (r.noteAfter && (r.noteAfter > d.now() || !isSendingHour(d.now()))) continue;
    const finding = await d.mailbox.findReply(letterOf(r), r.sendingAt ?? r.sentAt!);
    const open = stillOpen(r, findings).map(p => p.compraId);
    const reason = doubt(finding, open);
    if (reason) {
      await askOwner(d, r, reason, finding.state === "unreadable", lost);
      continue;
    }
    // Si cambió la lista de compras, el dueño aprobó otra nota: recibe la nueva y otras 24 horas.
    if (!r.noteAfter || r.notePurchases?.join() !== open.join()) {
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

/** Una respuesta que llega después de la nota. El dueño dice qué es. */
export async function watchReplies(d: Deps): Promise<number> {
  const lost: string[] = [];
  let found = 0;
  for (const r of await d.store.published()) {
    const finding = await d.mailbox.findReply(letterOf(r), r.noReplyAt ?? r.noteAt!);
    if (finding.state === "unreadable") d.log(`no pude revisar el buzón por el pedido ${r.id}`);
    if (finding.state !== "found") continue;
    found++;
    const patch: RequestPatch = { replyNoticeAt: d.now(), overdueReason: doubt(finding, [])! };
    if (await mustNotify(d, "late", { ...r, ...patch }, lost)) await d.store.update(r.id, "overdue", patch);
  }
  failIfLost(lost);
  return found;
}
