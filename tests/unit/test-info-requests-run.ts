/**
 * El job de los pedidos de información, con una base y un correo en memoria.
 *
 *   npx tsx tests/unit/test-info-requests-run.ts
 */
import type { RequestAuthority } from "../../shared/info-requests/authorities";
import type { Candidate, RequestPurchase } from "../../shared/info-requests/select";
import type { RequestStatus } from "../../shared/info-requests/state";
import { toCandidate } from "../../src/jobs/info-requests/candidate";
import { renderNotice } from "../../src/jobs/info-requests/notices";
import { closeStale, type Deps, type NoticeKind, notifyPending, releasePatch, retryNotices, selectRequests, sendDue, type StoredRequest } from "../../src/jobs/info-requests/run";
import { reviewOverdue, watchMail } from "../../src/jobs/info-requests/overdue";
import { announceReplies, ingestReplies, publishFindings } from "../../src/jobs/info-requests/replies";
import type { RequestReply } from "../../shared/info-requests/reply";
import type { MailboxFinding, ReplyMail } from "../../src/services/owner-mailbox";
import type { OwnerLetter, OwnerSendResult } from "../../src/services/owner-mailer";

let failed = 0;
function check(name: string, condition: boolean, detail: unknown = ""): void {
  if (!condition) failed++;
  (condition ? console.log : console.error)(`  ${condition ? "✓" : "✗"} ${name}${condition ? "" : ` -> ${JSON.stringify(detail)}`}`);
}

const purchase = (compraId: string, ...findings: string[]): RequestPurchase => ({
  compraId,
  releaseId: `adjudicacion-${compraId}`,
  organism: "OSE",
  suppliers: ["PROVEEDOR S A"],
  officialUrl: `https://www.comprasestatales.gub.uy/consultas/detalle/id/${compraId}`,
  excessUyu: 50_000,
  items: findings.map(f => ({ anomalyId: f, description: `ARTICULO ${f}`, unitPrice: 10, currency: "UYU" })),
});
const AUTHORITIES: Record<string, RequestAuthority> = { 66: { name: "OSE", channel: "email", address: "pasiva@ose.test", sourceUrl: "https://ose.test", verifiedAt: "2026-12-25" } };
const IDENTITY = { name: "NOMBRE-SECRETO", idNumber: "CEDULA-SECRETA", address: "DOMICILIO-SECRETO", contact: "CONTACTO-SECRETO" };
const TUESDAY_9 = "2027-01-12T12:00:30Z";
const WEDNESDAY_10 = "2027-01-13T13:00:05Z";

const mail = (...dates: string[]): MailboxFinding => ({ state: "read", messages: dates.map(at => ({ from: "ose.test", at: new Date(at), hidden: false })) });

function world(purchases = [purchase("1", "a"), purchase("2", "b")]) {
  const w = {
    clock: new Date(TUESDAY_9),
    candidates: purchases.map((p): Candidate => ({ authorityKey: "66", notable: true, purchase: p })),
    rows: [] as StoredRequest[],
    letters: [] as OwnerLetter[],
    notices: [] as { kind: NoticeKind; status: RequestStatus; text: string }[],
    noticeWorks: true,
    ready: true,
    linksWork: true,
    inbox: mail() as MailboxFinding,
    inboxReads: [] as Date[],
    replies: [] as ReplyMail[] | null,
    reading: (_m: ReplyMail, _r: StoredRequest): RequestReply | null => null,
    paidReads: 0,
    marked: [] as { anomalyId: string; requestId: string }[],
    beforePublish: () => {},
    beforeUpdate: () => {},
    authorities: structuredClone(AUTHORITIES),
    outcome: (): Promise<OwnerSendResult> => Promise.resolve({ outcome: "sent", messageId: "m" }),
    deps: null as unknown as Deps,
  };
  const pick = (f: (r: StoredRequest) => boolean) => Promise.resolve(w.rows.filter(f).map(r => structuredClone(r)));
  w.deps = {
    now: () => w.clock,
    get authorities() { return w.authorities; },
    linksWork: () => Promise.resolve(w.linksWork),
    identity: IDENTITY,
    log: () => {},
    collect: () => Promise.resolve(structuredClone(w.candidates)),
    letters: {
      ready: () => Promise.resolve(w.ready),
      send: (l) => {
        w.letters.push(l);
        return w.outcome();
      },
    },
    mailbox: {
      findReply: (_letter, since) => {
        w.inboxReads.push(since);
        return Promise.resolve(w.inbox);
      },
      readReplies: (_letter, _since, known) => Promise.resolve(w.replies && w.replies.filter(m => !known(m.at))),
    },
    readReply: (m, r) => {
      w.paidReads++;
      return Promise.resolve(w.reading(m, r));
    },
    notify: (kind, r, reply) => {
      if (w.noticeWorks) w.notices.push({ kind, status: r.status, text: JSON.stringify([r, renderNotice(kind, r, a => `https://sitio.test/${a}`, reply)]) });
      return Promise.resolve(w.noticeWorks);
    },
    store: {
      prior: () => pick(() => true),
      asked: ids => Promise.resolve(new Set(w.rows.flatMap(r => r.purchases.map(p => p.compraId)).filter(id => ids.includes(id)))),
      insert: (r) => {
        w.rows.push({ ...structuredClone(r), id: String(w.rows.length + 1) });
        return Promise.resolve(true);
      },
      unnotified: () => pick(r => r.status === "scheduled" && !r.notifiedAt),
      noticesDue: () => pick(r => !!r.noticeDue),
      due: now => pick(r => r.status === "scheduled" && !!r.sendAfter && r.sendAfter <= now),
      stale: before => pick(r => r.status === "sending" && !!r.sendingAt && r.sendingAt < before),
      pastDue: today => pick(r => r.status === "sent" && !!r.dueAt && r.dueAt < today && !r.noteHeldAt && !r.expiredAt),
      publish: (id, now) => {
        w.beforePublish();
        const row = w.rows.find(r => r.id === id && r.status === "sent" && !r.noteHeldAt && !!r.noteAfter && r.noteAfter <= now);
        if (row) Object.assign(row, { status: "overdue", noteAt: now, noticeDue: "published" });
        return Promise.resolve(!!row);
      },
      watching: today => pick(r => (r.status === "sent" && r.dueAt! >= today) || (r.status === "overdue" && !!r.noteAt && !r.noteHeldAt)),
      awaiting: since => pick(r => ["sent", "overdue", "answered", "denied", "redirected"].includes(r.status) && r.sentAt! >= since),
      replied: () => pick(r => !!r.replies?.length),
      addReply: (r, reply, patch) => {
        const row = w.rows.find(x => x.id === r.id && x.status === r.status && x.dueAt === r.dueAt);
        if (row) Object.assign(row, structuredClone(patch), { replies: [...(row.replies ?? []), structuredClone(reply)] });
        return Promise.resolve(!!row);
      },
      siblingReplies: r => Promise.resolve(w.rows.filter(x => x.id !== r.id && x.authorityKey === r.authorityKey).flatMap(x => x.replies ?? [])),
      announceReply: (id, at, notifiedAt, visibleAt) => {
        const row = w.rows.find(r => r.id === id)!;
        Object.assign(row.replies!.find(x => x.at.getTime() === at.getTime())!, { notifiedAt, visibleAt });
        return Promise.resolve();
      },
      markAnomalies: (findings) => {
        w.marked = findings.map(({ anomalyId, requestId }) => ({ anomalyId, requestId }));
        return Promise.resolve(findings.length);
      },
      update: (id, from, patch, dueAt) => {
        w.beforeUpdate();
        const row = w.rows.find(r => r.id === id && r.status === from && (!dueAt || r.dueAt === dueAt));
        if (row) Object.assign(row, structuredClone(patch));
        return Promise.resolve(!!row);
      },
    },
  };
  return w;
}
async function scheduled(purchases?: RequestPurchase[]) {
  const w = world(purchases);
  await selectRequests(w.deps);
  await notifyPending(w.deps);
  return w;
}

async function main() {
  console.log("🧪 aviso y espera");
  let w = await scheduled();
  check("un pedido con las dos compras, avisado", w.rows.length === 1 && w.rows[0]!.purchases.length === 2 && w.notices.length === 1);
  await selectRequests(w.deps);
  check("una compra pedida no entra otra vez", w.rows.length === 1);
  await sendDue(w.deps);
  w.clock = new Date("2027-01-13T12:00:05Z");
  await sendDue(w.deps);
  check("no sale antes de las 24 horas", w.letters.length === 0);
  w.clock = new Date(WEDNESDAY_10);
  await sendDue(w.deps);
  await sendDue(w.deps);
  check("sale una vez", w.letters.length === 1 && w.rows[0]!.status === "sent", w.rows[0]);
  check("va a la dirección del organismo, con identificador estable", w.letters[0]!.to === "pasiva@ose.test" && w.letters[0]!.messageId.includes("1"));
  check("el plazo son 20 días hábiles", w.rows[0]!.dueAt === "2027-02-12", w.rows[0]!.dueAt);

  console.log("🧪 identidad");
  check("la carta lleva la identidad", Object.values(IDENTITY).every(v => w.letters[0]!.text.includes(v)));
  check("ni la base ni los avisos la llevan", !/SECRET/.test(JSON.stringify([w.rows, w.notices])));

  console.log("🧪 aviso que falla");
  w = world();
  w.noticeWorks = false;
  await selectRequests(w.deps);
  check("dice que el aviso falló", await notifyPending(w.deps).then(() => false, () => true));
  w.clock = new Date("2027-01-14T13:00:00Z");
  await sendDue(w.deps);
  check("sin aviso no sale", w.letters.length === 0 && !w.rows[0]!.notifiedAt);
  w.noticeWorks = true;
  await notifyPending(w.deps);
  check("las 24 horas cuentan desde el aviso que llegó", w.rows[0]!.sendAfter?.toISOString() === "2027-01-15T13:00:00.000Z", w.rows[0]!.sendAfter);

  console.log("🧪 cambios antes de salir");
  w = await scheduled([purchase("1", "a", "a2"), purchase("2", "b")]);
  w.candidates = [{ authorityKey: "66", notable: true, purchase: purchase("1", "a") }];
  w.clock = new Date(WEDNESDAY_10);
  await sendDue(w.deps);
  const text = w.letters[0]!.text;
  check("sale sólo lo que sigue sin explicación", text.includes("N.º 1") && text.includes("ARTICULO a.") && !text.includes("ARTICULO a2") && !text.includes("N.º 2"), text);
  w = await scheduled();
  w.candidates = [];
  w.clock = new Date(WEDNESDAY_10);
  await sendDue(w.deps);
  check("sin compras se cancela y avisa", w.letters.length === 0 && w.rows[0]!.status === "cancelled" && w.notices.at(-1)!.status === "cancelled");
  w = await scheduled();
  w.rows[0]!.status = "cancelled";
  w.clock = new Date(WEDNESDAY_10);
  await sendDue(w.deps);
  check("un cancelado no sale", w.letters.length === 0);

  console.log("🧪 fallas del envío");
  for (const [name, outcome, status] of [
    ["rechazado", () => Promise.resolve({ outcome: "rejected", code: "EENVELOPE 550" } as const), "failed"],
    ["dudoso", () => Promise.resolve({ outcome: "unknown", code: "ETIMEDOUT" } as const), "uncertain"],
    ["excepción", () => Promise.reject(new Error("x")), "uncertain"],
  ] as [string, () => Promise<OwnerSendResult>, RequestStatus][]) {
    w = await scheduled();
    w.outcome = outcome;
    w.clock = new Date(WEDNESDAY_10);
    await sendDue(w.deps);
    await sendDue(w.deps);
    check(`${name}: queda ${status}, avisa y no reintenta`, w.rows[0]!.status === status && w.letters.length === 1 && w.notices.at(-1)!.kind === "problem", w.rows[0]);
  }
  w = await scheduled();
  w.clock = new Date(WEDNESDAY_10);
  const both = await Promise.all([sendDue(w.deps), sendDue(w.deps)]);
  check("dos corridas a la vez mandan una carta", w.letters.length === 1, both);
  w = await scheduled();
  w.ready = false;
  w.clock = new Date(WEDNESDAY_10);
  check("sin conexión no toma el pedido", await sendDue(w.deps).then(() => false, () => true) && w.rows[0]!.status === "scheduled");
  w.rows[0]!.status = "sending";
  w.rows[0]!.sendingAt = new Date("2027-01-13T12:20:00Z");
  w.ready = true;
  await closeStale(w.deps);
  await sendDue(w.deps);
  check("un envío cortado queda dudoso y no se repite", w.rows[0]!.status === "uncertain" && w.letters.length === 0);

  console.log("🧪 enlaces, dirección y avisos perdidos");
  w = world();
  w.linksWork = false;
  await selectRequests(w.deps);
  check("sin enlaces que anden no avisa", await notifyPending(w.deps).then(() => false, () => true) && w.notices.length === 0 && !w.rows[0]!.notifiedAt);
  w = await scheduled();
  w.linksWork = false;
  w.clock = new Date(WEDNESDAY_10);
  check("sin enlaces que anden no envía", await sendDue(w.deps).then(() => false, () => true) && w.letters.length === 0 && w.rows[0]!.status === "scheduled");

  w = await scheduled();
  w.authorities["66"]!.address = "nueva@ose.test";
  w.clock = new Date(WEDNESDAY_10);
  await sendDue(w.deps);
  check("una dirección corregida no sale sin otro aviso", w.letters.length === 0 && w.rows[0]!.status === "scheduled" && !w.rows[0]!.notifiedAt && !w.rows[0]!.sendAfter, w.rows[0]);
  await notifyPending(w.deps);
  w.clock = new Date("2027-01-14T13:00:00Z");
  await sendDue(w.deps);
  check("y espera otras 24 horas", w.letters.length === 0);
  w.clock = new Date("2027-01-14T14:00:05Z");
  await sendDue(w.deps);
  check("después va a la dirección nueva", w.letters.length === 1 && w.letters[0]!.to === "nueva@ose.test", w.letters);
  w = await scheduled();
  delete w.authorities["66"];
  w.clock = new Date(WEDNESDAY_10);
  await sendDue(w.deps);
  check("sin canal verificado se cancela y avisa", w.letters.length === 0 && w.rows[0]!.status === "cancelled" && w.notices.at(-1)!.kind === "problem", w.rows[0]);

  for (const [kind, outcome] of [["problem", { outcome: "unknown", code: "ETIMEDOUT" }], ["sent", { outcome: "sent", messageId: "m" }]] as [NoticeKind, OwnerSendResult][]) {
    w = await scheduled();
    w.outcome = () => Promise.resolve(outcome);
    w.noticeWorks = false;
    w.clock = new Date(WEDNESDAY_10);
    await sendDue(w.deps).catch(() => {});
    check(`${kind}: un aviso perdido queda anotado`, w.rows[0]!.noticeDue === kind, w.rows[0]);
    w.noticeWorks = true;
    await retryNotices(w.deps);
    await retryNotices(w.deps);
    check(`${kind}: sale en la próxima corrida, una vez`, w.notices.filter(n => n.kind === kind).length === 1 && !w.rows[0]!.noticeDue, w.notices.length);
  }

  w = await scheduled();
  Object.assign(w.rows[0]!, { status: "failed", extendedAt: new Date(), sentAt: new Date(), dueAt: "2027-02-12", noticeDue: "problem", lastError: "x" });
  Object.assign(w.rows[0]!, releasePatch("nueva@ose.test"));
  const { status, address, extendedAt, sentAt, dueAt, noticeDue, lastError, notifiedAt } = w.rows[0]!;
  check("liberar un rebotado lo deja como nuevo", status === "scheduled" && address === "nueva@ose.test" && [extendedAt, sentAt, dueAt, noticeDue, lastError, notifiedAt].every(v => v === undefined), w.rows[0]);

  console.log("🧪 horario y plazo");
  w = await scheduled();
  for (const at of ["2027-01-16T13:00:00Z", "2027-01-13T23:00:00Z", "2027-02-08T13:00:00Z"]) {
    w.clock = new Date(at);
    await sendDue(w.deps);
  }
  check("no sale un sábado, de noche ni en carnaval", w.letters.length === 0);
  w.clock = new Date(WEDNESDAY_10);
  await sendDue(w.deps);
  w.clock = new Date("2027-02-12T15:00:00Z");
  await reviewOverdue(w.deps);
  check("el último día todavía está en plazo", w.notices.at(-1)!.kind === "sent");

  console.log("🧪 vencido sin respuesta");
  const MONDAY = "2027-02-15T15:00:05Z";
  const TUESDAY = "2027-02-16T16:00:10Z";
  const overdueWorld = async () => {
    const v = await scheduled();
    v.clock = new Date(WEDNESDAY_10);
    await sendDue(v.deps);
    v.notices.length = 0;
    v.clock = new Date("2027-01-28T12:00:05Z");
    await watchMail(v.deps);
    v.clock = new Date(MONDAY);
    return v;
  };
  const kinds = (v: { notices: { kind: NoticeKind }[] }) => v.notices.map(n => n.kind).join();

  let v = await overdueWorld();
  await reviewOverdue(v.deps);
  await reviewOverdue(v.deps);
  check("sin respuesta avisa una vez, con la nota, y no publica", kinds(v) === "unanswered" && v.rows[0]!.status === "sent" && !v.rows[0]!.noteAt && v.notices[0]!.text.includes("no respondió un pedido"), v.notices);
  check("busca desde antes del envío", v.inboxReads[0]!.getTime() === v.rows[0]!.sendingAt!.getTime());
  v.clock = new Date("2027-02-16T14:59:00Z");
  await reviewOverdue(v.deps);
  check("no publica antes de las 24 horas", v.rows[0]!.status === "sent");
  v.clock = new Date("2027-02-16T21:30:00Z");
  await reviewOverdue(v.deps);
  check("no publica fuera de hora", v.rows[0]!.status === "sent");
  v.clock = new Date(TUESDAY);
  await reviewOverdue(v.deps);
  check("sin respuesta la publica y lo avisa", v.rows[0]!.status === "overdue" && v.rows[0]!.noteAt?.getTime() === v.clock.getTime() && kinds(v) === "unanswered,published" && !v.rows[0]!.noticeDue, v.rows[0]);
  await reviewOverdue(v.deps);
  check("la publica una sola vez", v.notices.length === 2);

  v = await overdueWorld();
  v.inbox = mail("2027-02-01T12:00:00Z");
  await reviewOverdue(v.deps);
  await reviewOverdue(v.deps);
  check("con un mensaje pregunta una vez y no programa la nota", kinds(v) === "due" && !v.rows[0]!.noteAfter && v.notices[0]!.text.includes("ose.test"), v.notices);
  v.inbox = { state: "unreadable" };
  await reviewOverdue(v.deps);
  check("un buzón caído después no repite la pregunta", v.notices.length === 1);
  v.inbox = mail("2027-02-15T12:00:00Z");
  await reviewOverdue(v.deps);
  check("un mensaje nuevo sí se avisa", kinds(v) === "due,due");

  v = await overdueWorld();
  await reviewOverdue(v.deps);
  v.inbox = mail("2027-02-16T12:00:00Z");
  v.clock = new Date(TUESDAY);
  await reviewOverdue(v.deps);
  check("una respuesta dentro de las 24 horas frena la nota", v.rows[0]!.status === "sent" && kinds(v) === "unanswered,due" && !v.rows[0]!.noteAfter, v.rows[0]);

  v = await overdueWorld();
  v.inbox = { state: "unreadable" };
  await reviewOverdue(v.deps);
  check("si no puede leer el buzón, pregunta", kinds(v) === "due" && v.rows[0]!.status === "sent");
  v.inbox = mail();
  await reviewOverdue(v.deps);
  check("cuando el buzón vuelve, empiezan las 24 horas", kinds(v) === "due,unanswered" && v.rows[0]!.noteAfter! > v.clock);
  v.inbox = { state: "unreadable" };
  v.clock = new Date(TUESDAY);
  await reviewOverdue(v.deps);
  check("sin segunda lectura no publica", v.rows[0]!.status === "sent" && kinds(v) === "due,unanswered,due");

  v = await overdueWorld();
  v.candidates = [];
  await reviewOverdue(v.deps);
  check("si el precio ya no llama la atención, decide el dueño", kinds(v) === "due" && !v.rows[0]!.noteAfter);

  v = await overdueWorld();
  v.candidates = v.candidates.slice(0, 1);
  await reviewOverdue(v.deps);
  v.clock = new Date(TUESDAY);
  await reviewOverdue(v.deps);
  check("la nota lleva sólo las compras que siguen sin explicación", v.rows[0]!.status === "overdue" && v.rows[0]!.notePurchases?.map(p => p.compraId).join() === "1", v.rows[0]);

  v = await overdueWorld();
  v.noticeWorks = false;
  const lostNote = await reviewOverdue(v.deps).then(() => "", (e: Error) => e.message);
  check("sin aviso entregado no hay nota programada", !v.rows[0]!.noteAfter && lostNote.includes("sin entregar"));
  v.noticeWorks = true;
  v.linksWork = false;
  const noLinks = await reviewOverdue(v.deps).then(() => "", (e: Error) => e.message);
  check("sin enlaces que anden no hay nota programada", !v.rows[0]!.noteAfter && noLinks.includes("enlaces"));

  v = await overdueWorld();
  await reviewOverdue(v.deps);
  v.clock = new Date(TUESDAY);
  v.beforePublish = () => { v.rows[0]!.noteHeldAt = v.clock; };
  await reviewOverdue(v.deps);
  check("si el dueño la frena en el mismo segundo, no sale", v.rows[0]!.status === "sent" && kinds(v) === "unanswered");

  v = await overdueWorld();
  await reviewOverdue(v.deps);
  v.clock = new Date(TUESDAY);
  v.inbox = mail("2027-02-16T12:00:00Z");
  v.beforeUpdate = () => { v.rows[0]!.dueAt = "2027-03-12"; v.rows[0]!.noteAfter = undefined; };
  await reviewOverdue(v.deps);
  check("una prórroga marcada durante la corrida no se pisa", !v.rows[0]!.overdueNoticeAt && !v.rows[0]!.noteAfter && v.rows[0]!.status === "sent", v.rows[0]);

  v = await overdueWorld();
  v.candidates[1]!.notable = false;
  await reviewOverdue(v.deps);
  check("la nota no nombra una compra que sólo alcanzaba para el pedido", v.rows[0]!.notePurchases?.map(p => p.compraId).join() === "1", v.rows[0]);

  console.log("🧪 la respuesta, del buzón a la anomalía");
  const REPLY_AT = "2027-01-19T12:00:00Z";
  const replyMail = (at = REPLY_AT): ReplyMail => ({ from: "ose.test", at: new Date(at), inThread: true, subject: "Re", text: "", attachments: [] });
  const says = (kind: RequestReply["kind"], quotes: string[] = []) => (m: ReplyMail): RequestReply => ({
    at: m.at, from: m.from, kind, attachments: 1, unread: 0,
    findings: quotes.map(q => ({ compraId: "1", releaseId: "adjudicacion-1", anomalyId: "a", item: "ARTICULO a", cause: "error-carga", quote: q })),
  });
  const sentWorld = async (reading: (m: ReplyMail) => RequestReply | null) => {
    const x = await scheduled();
    x.clock = new Date(WEDNESDAY_10);
    await sendDue(x.deps);
    x.notices.length = 0;
    x.replies = [replyMail()];
    x.inbox = mail(REPLY_AT);
    x.reading = reading;
    x.clock = new Date("2027-01-20T12:00:05Z");
    return x;
  };
  v = await sentWorld(says("respondio", ["El precio unitario publicado tiene un error."]));
  await ingestReplies(v.deps);
  await ingestReplies(v.deps);
  check("la lee y la paga una vez, y marca el pedido como contestado", v.paidReads === 1 && v.rows[0]!.status === "answered" && !!v.rows[0]!.repliedAt, v.rows[0]);
  await announceReplies(v.deps);
  await announceReplies(v.deps);
  await watchMail(v.deps);
  check("avisa una vez, con la cita", kinds(v) === "reply" && v.notices[0]!.text.includes("tiene un error"), v.notices);
  await publishFindings(v.deps);
  check("no publica antes de las 24 horas", v.marked.length === 0);
  v.clock = new Date("2027-01-21T13:00:05Z");
  await publishFindings(v.deps);
  check("después la cita pasa a su anomalía", v.marked.length === 1 && v.marked[0]!.anomalyId === "a", v.marked);
  v.rows[0]!.replies![0]!.heldAt = v.clock;
  await publishFindings(v.deps);
  check("si el dueño la frena, sale de la anomalía", v.marked.length === 0);

  v = await sentWorld(says("respondio", ["El precio unitario publicado tiene un error."]));
  await ingestReplies(v.deps);
  v.noticeWorks = false;
  await announceReplies(v.deps).catch(() => {});
  v.clock = new Date("2027-02-20T13:00:05Z");
  await publishFindings(v.deps);
  check("sin aviso entregado no publica nunca", v.marked.length === 0 && !v.rows[0]!.replies![0]!.visibleAt);

  v = await sentWorld(says("prorroga"));
  await ingestReplies(v.deps);
  check("una prórroga suma veinte días hábiles", v.rows[0]!.status === "sent" && v.rows[0]!.dueAt === "2027-03-12" && !!v.rows[0]!.extendedAt, v.rows[0]);
  v.replies = [replyMail(), replyMail("2027-01-19T13:00:00Z")];
  await ingestReplies(v.deps);
  check("un segundo aviso de prórroga no suma otra", v.rows[0]!.dueAt === "2027-03-12");

  v = await sentWorld(says("acuse"));
  await ingestReplies(v.deps);
  await announceReplies(v.deps);
  await watchMail(v.deps);
  check("un acuse no cambia el pedido ni molesta al dueño", v.rows[0]!.status === "sent" && v.notices.length === 0, v.notices);
  v.clock = new Date("2027-02-05T12:00:05Z");
  await watchMail(v.deps);
  v.clock = new Date(MONDAY);
  await reviewOverdue(v.deps);
  check("y no frena la nota al vencer", kinds(v) === "unanswered", v.notices.map(n => n.kind));

  v = await sentWorld(m => ({ ...says("acuse")(m), model: "m" }));
  await ingestReplies(v.deps);
  await announceReplies(v.deps);
  await watchMail(v.deps);
  check("un acuse que clasificó la IA tampoco molesta", v.notices.length === 0);
  v.clock = new Date("2027-02-05T12:00:05Z");
  await watchMail(v.deps);
  v.clock = new Date(MONDAY);
  await reviewOverdue(v.deps);
  check("pero al vencer pregunta: pudo ser la respuesta", kinds(v) === "due" && !v.rows[0]!.noteAfter, v.notices.map(n => n.kind));

  v = await sentWorld(says("nego"));
  await ingestReplies(v.deps);
  v.replies = [replyMail(), replyMail("2027-01-19T13:00:00Z")];
  v.reading = says("respondio");
  await ingestReplies(v.deps);
  check("los documentos que llegan después cambian un «negó» que leyó el job", v.rows[0]!.status === "answered");
  v.replies = [replyMail("2027-01-19T14:00:00Z")];
  v.reading = says("nego");
  await ingestReplies(v.deps);
  check("un «negó» posterior no cambia un «contestó»", v.rows[0]!.status === "answered");
  v = await sentWorld(says("respondio"));
  v.rows[0]!.status = "denied";
  await ingestReplies(v.deps);
  check("lo que marcó el dueño no cambia", v.rows[0]!.status === "denied");

  v = await sentWorld(() => { throw new Error("x"); });
  v.clock = new Date("2027-01-23T12:00:05Z");
  await ingestReplies(v.deps);
  check("después de tres días de fallas lo lee el dueño", v.rows[0]!.replies?.[0]?.kind === "sin-leer", v.rows[0]);

  v = await sentWorld(says("respondio"));
  v.rows.push({ ...structuredClone(v.rows[0]!), id: "2", purchases: [purchase("9", "z")] });
  v.reading = (m: ReplyMail) => (v.paidReads === 1 ? says("respondio")(m) : null);
  await ingestReplies(v.deps);
  await watchMail(v.deps);
  check("la respuesta a una carta no se avisa por la otra, y queda guardada", v.rows[0]!.status === "answered" && v.rows[1]!.status === "sent" && v.rows[1]!.mail?.length === 1 && v.notices.length === 0, v.rows[1]);
  const answeredBoth = structuredClone(v.rows);
  v.rows[1]!.mail = [{ from: "tramitesenlinea.gub.uy", at: new Date("2027-01-18T12:00:00Z"), hidden: false }];
  await watchMail(v.deps);
  check("un acuse del portal guardado para otro organismo se borra", v.rows[1]!.mail?.map(m => m.from).join() === "ose.test", v.rows[1]);
  v.rows = structuredClone(answeredBoth);
  v.candidates = [{ authorityKey: "66", notable: true, purchase: purchase("9", "z") }];
  v.clock = new Date("2027-02-05T12:00:05Z");
  await watchMail(v.deps);
  v.clock = new Date(MONDAY);
  await reviewOverdue(v.deps);
  v.clock = new Date(TUESDAY);
  await reviewOverdue(v.deps);
  check("si pudo contestar las dos cartas, la nota de la otra no sale: decide el dueño", v.rows[1]!.status === "sent" && !v.rows[1]!.noteAfter && kinds(v) === "due", v.notices.map(n => n.kind));
  v.rows = structuredClone(answeredBoth);
  Object.assign(v.rows[1]!, { status: "overdue", noteAt: new Date("2027-01-18T12:00:00Z"), notePurchases: v.rows[1]!.purchases, mail: undefined });
  v.notices.length = 0;
  await watchMail(v.deps);
  check("con la nota de la otra publicada, sí se avisa", kinds(v) === "mail", v.notices.map(n => n.kind));

  v = await overdueWorld();
  v.candidates.forEach((x) => { x.notable = false; });
  await reviewOverdue(v.deps);
  const reads = v.inboxReads.length;
  await reviewOverdue(v.deps);
  check("sin compras para una nota se cierra sin molestar ni leer el buzón otra vez", v.notices.length === 0 && !!v.rows[0]!.expiredAt && v.rows[0]!.status === "sent" && v.inboxReads.length === reads, v.rows[0]);
  v = await overdueWorld();
  v.candidates.forEach((x) => { x.notable = false; });
  v.inbox = mail("2027-02-01T12:00:00Z");
  v.noticeWorks = false;
  await reviewOverdue(v.deps).catch(() => {});
  check("con un mensaje pendiente y el aviso caído no se cierra", !v.rows[0]!.expiredAt);
  v.noticeWorks = true;
  await reviewOverdue(v.deps);
  check("con el aviso entregado sí", kinds(v) === "due" && !!v.rows[0]!.expiredAt, v.rows[0]);

  v = await sentWorld(says("sin-leer"));
  await ingestReplies(v.deps);
  await announceReplies(v.deps);
  await watchMail(v.deps);
  check("lo que no se pudo leer lo decide el dueño, con un solo aviso", kinds(v) === "reply" && v.rows[0]!.status === "sent" && !v.rows[0]!.replies![0]!.visibleAt, v.notices);
  v.clock = new Date(MONDAY);
  await reviewOverdue(v.deps);
  check("y frena la nota hasta que decida", kinds(v) === "reply,due" && !v.rows[0]!.noteAfter);

  v = await sentWorld(() => { throw new Error("CONTENIDO-PRIVADO"); });
  const readError = await ingestReplies(v.deps).then(() => "", (e: Error) => e.message);
  check("una lectura fallida se reintenta y no repite el correo en el error", readError.includes("sin leer") && !readError.includes("PRIVADO") && !v.rows[0]!.replies);

  console.log("🧪 lo que dice la nota");
  const twoItems = [purchase("1", "a"), purchase("1", "b")];
  v = world();
  v.candidates = twoItems.map((p, i): Candidate => ({ authorityKey: "66", notable: true, purchase: { ...p, excessUyu: i ? 2_000_000 : 30_000 } }));
  await selectRequests(v.deps);
  await notifyPending(v.deps);
  v.clock = new Date(WEDNESDAY_10);
  await sendDue(v.deps);
  v.candidates = v.candidates.slice(0, 1);
  v.clock = new Date("2027-01-28T12:00:05Z");
  await watchMail(v.deps);
  v.clock = new Date(MONDAY);
  await reviewOverdue(v.deps);
  const planned = v.rows[0]!.notePurchases!;
  check("un artículo corregido sale de la nota, con su diferencia", planned.length === 1 && planned[0]!.excessUyu === 30_000 && planned[0]!.items.map(i => i.anomalyId).join() === "a", planned);

  v = await overdueWorld();
  v.inbox = mail("2027-02-01T12:00:00Z");
  await reviewOverdue(v.deps);
  v.candidates = v.candidates.slice(0, 1);
  v.noticeWorks = false;
  await reviewOverdue(v.deps).catch(() => {});
  check("si el Estado corrige un precio, la pregunta vieja ya no puede publicarlo", v.rows[0]!.notePurchases === undefined, v.rows[0]);
  v.noticeWorks = true;
  await reviewOverdue(v.deps);
  await reviewOverdue(v.deps);
  check("y pregunta otra vez, con la nota corregida", kinds(v) === "due,due" && v.rows[0]!.notePurchases?.map(p => p.compraId).join() === "1", v.notices.map(n => n.kind));
  v.candidates = [];
  await reviewOverdue(v.deps);
  check("si ya no queda ninguna compra, no hay nota que publicar", kinds(v) === "due,due,due" && !v.rows[0]!.notePurchases, v.rows[0]);

  console.log("🧪 el buzón, todos los días");
  const inTerm = async () => {
    const x = await scheduled();
    x.clock = new Date(WEDNESDAY_10);
    await sendDue(x.deps);
    x.notices.length = 0;
    x.clock = new Date("2027-01-20T12:00:05Z");
    return x;
  };
  v = await inTerm();
  v.inbox = mail("2027-01-19T12:00:00Z");
  await watchMail(v.deps);
  await watchMail(v.deps);
  check("un mensaje dentro del plazo se avisa una vez", kinds(v) === "mail" && v.rows[0]!.mail?.[0]?.from === "ose.test", v.notices);
  v.inbox = mail();
  v.clock = new Date("2027-02-05T12:00:05Z");
  await watchMail(v.deps);
  v.clock = new Date(MONDAY);
  await reviewOverdue(v.deps);
  check("si Gmail ya borró ese mensaje, igual pregunta y no publica", kinds(v) === "mail,due" && !v.rows[0]!.noteAfter, v.notices.map(n => n.kind));

  v = await inTerm();
  v.inbox = { state: "read", messages: [
    { from: "ose.test", at: new Date("2027-01-19T14:00:00Z"), hidden: true },
    { from: "boletin.test", at: new Date("2027-01-19T15:00:00Z"), hidden: false },
  ] };
  await watchMail(v.deps);
  check("nombra todos los mensajes y dice cuál está en spam", v.notices[0]!.text.includes("ose.test el 19/01/2027 (en spam o papelera)") && v.notices[0]!.text.includes("boletin.test el 19/01/2027"), v.notices);

  v = await inTerm();
  v.inbox = { state: "unreadable" };
  await watchMail(v.deps);
  check("una lectura fallida dentro del plazo no molesta al dueño", v.notices.length === 0);
  v.inbox = mail();
  v.clock = new Date(MONDAY);
  await reviewOverdue(v.deps);
  check("con un mes sin leer el buzón, pregunta", kinds(v) === "due" && !v.rows[0]!.noteAfter, v.rows[0]);

  v = await inTerm();
  v.inbox = mail("2027-02-14T12:00:00Z");
  v.clock = new Date(MONDAY);
  await reviewOverdue(v.deps);
  check("un mensaje no tapa los días sin leer el buzón", kinds(v) === "due" && v.notices[0]!.text.includes("llegó un mensaje") && v.notices[0]!.text.includes("más de 20 días"), v.notices);

  console.log("🧪 después de publicar");
  const publishedWorld = async () => {
    const x = await overdueWorld();
    await reviewOverdue(x.deps);
    x.clock = new Date(TUESDAY);
    await reviewOverdue(x.deps);
    x.notices.length = 0;
    return x;
  };
  v = await publishedWorld();
  v.inbox = { state: "unreadable" };
  v.clock = new Date("2027-02-17T12:00:00Z");
  await watchMail(v.deps);
  check("una lectura fallida no alarma", v.notices.length === 0);
  v.clock = new Date("2027-02-19T12:00:00Z");
  await watchMail(v.deps);
  await watchMail(v.deps);
  check("dos días sin leer el buzón se avisan una vez", kinds(v) === "mail" && v.notices[0]!.text.includes("no pude revisar tu Gmail"), v.notices);
  v = await publishedWorld();
  v.inbox = mail("2027-02-17T12:00:00Z");
  v.clock = new Date("2027-02-18T12:00:00Z");
  await watchMail(v.deps);
  await watchMail(v.deps);
  check("un mensaje posterior se avisa una vez", kinds(v) === "mail" && v.rows[0]!.mailNotifiedAt?.toISOString() === "2027-02-17T12:00:00.000Z", v.notices);
  v.inbox = mail("2027-02-19T12:00:00Z");
  v.clock = new Date("2027-02-20T12:00:00Z");
  await watchMail(v.deps);
  check("otro mensaje, mientras el primero espera, también", kinds(v) === "mail,mail");

  v = await publishedWorld();
  v.inbox = { state: "unreadable" };
  v.clock = new Date("2027-02-19T12:00:00Z");
  await watchMail(v.deps);
  v.inbox = mail();
  v.clock = new Date("2027-03-20T12:00:00Z");
  await watchMail(v.deps);
  await watchMail(v.deps);
  check("si el buzón vuelve después de un mes, pregunta una vez", kinds(v) === "mail,mail" && v.notices[1]!.text.includes("más de 20 días") && v.rows[0]!.mailGap === true, v.notices.map(n => n.kind));

  console.log("🧪 de la anomalía al caso");
  const anomaly = {
    releaseId: "adjudicacion-1", dataVersion: "c1", detectedValue: 300, currency: "USD", expectedRange: { max: 100 },
    metadata: { supplierName: "P", itemQuantity: 10, itemClassification: { description: "GUANTE" } },
    aiVerdict: { explainable: "no", dataVersion: "c1", scoredAt: new Date("2027-01-01T00:00:00Z") },
  };
  const release = { id: "adjudicacion-1", ocid: "ocds-yfs5dr-1", date: new Date("2026-10-05T00:00:00Z"), buyer: { id: "3-1", name: "Dirección General de Secretaría de Estado" } };
  const rates = { byMonth: { "2026-10": { usd: 40 } }, latestUi: null };
  const now = new Date(TUESDAY_9);
  const c = toCandidate(anomaly, release, "OBJETO", rates, now);
  check("pasa el exceso a pesos del mes de la compra", c?.purchase.excessUyu === 80_000, c);
  check("la clave es la autoridad y el nombre dice el ministerio", c?.authorityKey === "3" && c.purchase.organism.startsWith("Ministerio de Defensa"), c);
  check("sin cotización se pide igual, pero no va a una nota", (({ notable, purchase: p }) => !notable && p.excessUyu === 0)(toCandidate(anomaly, release, "", { byMonth: {}, latestUi: null }, now)!));
  check("sin explicación y con exceso alto puede ir a una nota", c?.notable === true);
  check("una dudosa se pide y no va a una nota", toCandidate({ ...anomaly, aiVerdict: { ...anomaly.aiVerdict, explainable: "uncertain" } }, release, "", rates, now)?.notable === false);
  check("un exceso chico se pide y no va a una nota", toCandidate({ ...anomaly, detectedValue: 110 }, release, "", rates, now)?.notable === false);
  check("con un veredicto viejo no entra", toCandidate({ ...anomaly, dataVersion: "c2" }, release, "", rates, now) === null);
  check("sin número de compra no entra", toCandidate(anomaly, { ...release, ocid: undefined }, "", rates, now) === null);
  check("una cantidad en cero vale uno", toCandidate({ ...anomaly, currency: "UYU", detectedValue: 30_100, metadata: { ...anomaly.metadata, itemQuantity: 0 } }, release, "", rates, now)?.purchase.excessUyu === 30_000);

  if (failed) {
    console.error(`\n❌ ${failed} fallas`);
    process.exit(1);
  }
  console.log("\n✅ job de pedidos");
}
void main();
