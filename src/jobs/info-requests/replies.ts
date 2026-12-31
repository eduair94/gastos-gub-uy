/**
 * La respuesta de cada organismo, del buzón a la anomalía.
 *
 * REGLA: nada se publica sin aviso al dueño y sin que pasen 24 horas hábiles. La respuesta leída queda en
 * la base antes de avisar: la lectura con IA se paga una sola vez.
 */
import { nextSendSlot } from "../../../shared/info-requests/deadline";
import { extensionPatch, replyAction, type RequestReply, visibleFindings } from "../../../shared/info-requests/reply";
import { nextStatus } from "../../../shared/info-requests/state";
import { type Deps, failIfLost, letterRef, mustNotify, type RequestPatch, requireLinks, type StoredRequest } from "./run";

/** Un organismo puede mandar los documentos en varias tandas, mucho después de contestar. */
const LISTEN_MS = 180 * 24 * 3_600_000;

function effect(r: StoredRequest, reply: RequestReply, now: Date): RequestPatch {
  const action = replyAction(reply.kind);
  const status = action && nextStatus(r.status, action);
  if (!status) return {};
  if (action === "extended") return r.extendedAt ? {} : { ...extensionPatch(r.dueAt, now), status, noticeDue: undefined };
  // Un segundo correo con documentos no cambia un «negó» que marcó el dueño.
  return { status, repliedAt: r.repliedAt ?? now, noteAfter: undefined, noticeDue: undefined };
}

/** Lee los mensajes nuevos de cada pedido. Un mensaje que falla se intenta en la próxima corrida. */
export async function ingestReplies(d: Deps): Promise<number> {
  let read = 0;
  const failures: string[] = [];
  for (let r of await d.store.awaiting(new Date(d.now().getTime() - LISTEN_MS))) {
    const known = new Set((r.replies ?? []).map(x => x.at.getTime()));
    const mails = await d.mailbox.readReplies(letterRef(r), r.sendingAt ?? r.sentAt!, at => known.has(at.getTime()));
    if (!mails) {
      d.log(`no pude leer las respuestas del pedido ${r.id}`);
      continue;
    }
    for (const mail of mails) {
      try {
        const reply = await d.readReply(mail, r);
        if (!reply) continue;
        const patch = effect(r, reply, d.now());
        if (!await d.store.addReply(r, reply, patch)) break; // el dueño cambió el pedido: sigue en la próxima corrida
        r = { ...r, ...patch, replies: [...(r.replies ?? []), reply] };
        read++;
        d.log(`pedido ${r.id} a ${r.authorityName}: ${reply.kind}, ${reply.findings.length} citas`);
      }
      catch (err) {
        failures.push(`${r.id}: ${err instanceof Error ? err.name : "error"}`); // el mensaje puede repetir el correo
      }
    }
  }
  if (failures.length) throw new Error(`respuestas sin leer: ${failures.join(", ")}`);
  return read;
}

/** Avisa cada respuesta una vez. Las citas se publican 24 horas hábiles después del aviso que sí llegó. */
export async function announceReplies(d: Deps): Promise<number> {
  const lost: string[] = [];
  let told = 0;
  for (const r of await d.store.replied()) {
    for (const reply of r.replies ?? []) {
      if (reply.notifiedAt || reply.kind === "acuse") continue;
      if (!told) await requireLinks(d);
      const notifiedAt = d.now();
      const visibleAt = reply.kind === "sin-leer" ? undefined : nextSendSlot(notifiedAt);
      if (!await mustNotify(d, "reply", r, lost, { ...reply, visibleAt })) continue;
      await d.store.announceReply(r.id, reply.at, notifiedAt, visibleAt);
      told++;
    }
  }
  failIfLost(lost);
  return told;
}

/** Copia a cada anomalía la cita que ya se publicó. Se repite en cada corrida: el detector rehace las anomalías. */
export async function publishFindings(d: Deps): Promise<number> {
  const now = d.now();
  const findings = (await d.store.replied()).flatMap(r => visibleFindings(r, now).map(f => ({ ...f, requestId: r.id })));
  const marked = await d.store.markAnomalies(findings);
  if (findings.length) d.log(`citas publicadas: ${findings.length}, en ${marked} anomalías`);
  return marked;
}
