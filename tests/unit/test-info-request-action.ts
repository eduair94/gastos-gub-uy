/**
 * Los enlaces firmados con los que el dueño cancela un pedido o marca la respuesta.
 *
 *   npx tsx tests/unit/test-info-request-action.ts
 */
import { type ActionStore, applyOwnerAction, describeOwnerAction, isSignedLink } from "../../app/server/utils/info-request-action";
import { createLinkToken } from "../../shared/alerts/link-token";
import type { OwnerAction, RequestStatus } from "../../shared/info-requests/state";
import type { IInfoRequest } from "../../shared/models/info_request";

let failed = 0;
function check(name: string, condition: boolean, detail: unknown = ""): void {
  if (!condition) failed++;
  (condition ? console.log : console.error)(`  ${condition ? "✓" : "✗"} ${name}${condition ? "" : ` -> ${JSON.stringify(detail)}`}`);
}

const NOTE = [{ compraId: "7", releaseId: "adjudicacion-7", organism: "OSE", suppliers: [], officialUrl: "u", excessUyu: 1, items: [] }];
const SECRET = "secreto-de-prueba";
const now = new Date("2027-02-15T15:00:00Z");
const token = (action: string, secret = SECRET, issued = now) => createLinkToken(`id1:${action}`, secret, 3600, issued);

function world(status: RequestStatus, extra: Partial<IInfoRequest> = {}) {
  const row: IInfoRequest = {
    authorityKey: "66", authorityName: "OSE", channel: "email", address: "a@b.test", title: "T", body: "CUERPO", status, createdAt: now,
    purchases: [{ compraId: "7", releaseId: "adjudicacion-7", organism: "OSE", suppliers: [], officialUrl: "u", excessUyu: 1, items: [] }],
    ...extra,
  };
  const w = { row, writes: 0, beforeWrite: () => {} };
  const store: ActionStore = {
    find: id => Promise.resolve(id === "id1" ? structuredClone(w.row) : null),
    update: (_id, from, patch) => {
      w.beforeWrite();
      if (w.row.status !== from) return Promise.resolve(false);
      Object.assign(w.row, patch);
      w.writes++;
      return Promise.resolve(true);
    },
  };
  const act = (action: OwnerAction) => applyOwnerAction(store, token(action), SECRET, now);
  return { w, store, act };
}

async function main() {
  console.log("🧪 enlaces del dueño");
  const open = world("scheduled");
  for (const [name, t] of [["roto", "x"], ["de otra firma", token("cancel", "otra")], ["vencido", token("cancel", SECRET, new Date("2027-01-01T00:00:00Z"))], ["de una acción inventada", token("borrar")]] as const) {
    const r = await applyOwnerAction(open.store, t, SECRET, now);
    check(`un enlace ${name} no hace nada`, !r.ok && r.status === null && open.w.writes === 0, r);
  }
  check("sin secreto configurado no hay enlaces", !(await applyOwnerAction(open.store, token("cancel", ""), "", now)).ok);

  const cancel = await open.act("cancel");
  check("cancela antes de salir", cancel.ok && cancel.status === "cancelled");
  const again = await open.act("cancel");
  check("repetir la acción no es un error", again.ok && again.status === "cancelled" && open.w.writes === 1);
  const late = await world("sent", { dueAt: "2027-02-12" }).act("cancel");
  check("un pedido que ya salió no se cancela, y lo dice", !late.ok && late.status === "sent");

  const race = world("scheduled");
  race.w.beforeWrite = () => { race.w.row.status = "sending"; };
  const lost = await race.act("cancel");
  check("si salió en el mismo segundo, gana el envío y lo dice", !lost.ok && lost.status === "sending" && race.w.writes === 0, lost);

  const reply = world("sent", { dueAt: "2027-02-12" });
  check("marca la respuesta", (await reply.act("answered")).status === "answered");
  check("corrige una respuesta mal marcada", (await reply.act("denied")).status === "denied");

  const extension = world("sent", { dueAt: "2027-02-12", overdueNoticeAt: now });
  await extension.act("extended");
  const due = extension.w.row.dueAt;
  await extension.act("extended");
  check("la prórroga suma 20 días hábiles una vez y vuelve a avisar", due === "2027-03-12" && extension.w.row.dueAt === due && extension.w.row.overdueNoticeAt === undefined, extension.w.row);

  check("no hay vencido antes de tiempo", !(await world("sent", { dueAt: "2027-02-15" }).act("overdue")).ok);
  check("sin compras que nombrar no hay nota", !(await world("sent", { dueAt: "2027-02-12" }).act("overdue")).ok);
  check("el vencido lo confirma el dueño", (await world("sent", { dueAt: "2027-02-12", notePurchases: NOTE }).act("overdue")).status === "overdue");

  const doubt = world("uncertain", { sendingAt: new Date("2027-01-13T13:00:00Z"), lastError: "x" });
  await doubt.act("delivered");
  check("un dudoso que salió cuenta desde el envío", doubt.w.row.status === "sent" && doubt.w.row.dueAt === "2027-02-12" && doubt.w.row.lastError === undefined, doubt.w.row);
  const pending = world("uncertain", { noticeDue: "problem" });
  await pending.act("answered");
  check("lo que marca el dueño cierra el aviso pendiente", pending.w.row.noticeDue === undefined, pending.w.row);
  const good = await describeOwnerAction(open.store, token("cancel"), SECRET, now);
  check("el control de enlaces distingue la firma del pedido", good !== null && isSignedLink(createLinkToken("000000000000000000000000:cancel", SECRET, 60, now), SECRET, now) && !isSignedLink(token("cancel", "otra"), SECRET, now));
  check("un rebote queda para corregir", (await world("sent", { dueAt: "2027-02-12" }).act("bounced")).status === "failed");

  console.log("🧪 enlaces de la nota");
  const early = await world("sent", { dueAt: "2027-02-15" }).act("hold");
  check("no hay nota que frenar antes del vencimiento", !early.ok);
  const planned = world("sent", { dueAt: "2027-02-12", noteAfter: now, notePurchases: NOTE });
  const held = await planned.act("hold");
  check("frena la nota y el pedido sigue enviado", held.ok && held.status === "sent" && planned.w.row.noteHeldAt?.getTime() === now.getTime(), planned.w.row);
  check("frenarla dos veces no es un error", (await planned.act("hold")).ok && planned.w.writes === 1);
  await planned.act("overdue");
  check("el dueño puede publicarla después", planned.w.row.status === "overdue" && planned.w.row.noteAt?.getTime() === now.getTime() && !planned.w.row.noteHeldAt, planned.w.row);
  const out = world("overdue", { dueAt: "2027-02-12", noteAt: now });
  check("retira una nota publicada", (await out.act("hold")).ok && !!out.w.row.noteHeldAt && out.w.row.status === "overdue");
  const crossed = world("sent", { dueAt: "2027-02-12", noteAfter: now });
  crossed.w.beforeWrite = () => { crossed.w.row.status = "overdue"; crossed.w.row.noteAt = now; crossed.w.beforeWrite = () => {}; };
  check("si salió en el mismo segundo, la retira", (await crossed.act("hold")).ok && !!crossed.w.row.noteHeldAt, crossed.w.row);
  const ack = new Date("2027-02-14T12:00:00Z");
  const noted = { dueAt: "2027-02-12", notePurchases: NOTE, noteAt: new Date("2027-02-13T15:00:00Z"), mailFrom: "ose.test", mailNotifiedAt: ack };
  const dismissed = world("overdue", { ...noted, mailAt: ack });
  await dismissed.act("overdue");
  check("descartar un acuse conserva la nota y su fecha", dismissed.w.row.mailDismissedAt?.getTime() === ack.getTime() && dismissed.w.row.noteAt?.toISOString() === "2027-02-13T15:00:00.000Z", dismissed.w.row);
  const unseen = world("overdue", { ...noted, mailAt: new Date("2027-02-15T12:00:00Z") });
  await unseen.act("overdue");
  check("descartar un acuse no descarta otro mensaje sin avisar", unseen.w.row.mailDismissedAt! < unseen.w.row.mailAt!, unseen.w.row);
  await dismissed.act("answered");
  check("la respuesta guarda su fecha", dismissed.w.row.repliedAt?.getTime() === now.getTime());
  const longer = world("overdue", { dueAt: "2027-02-12", noteAt: now, noteAfter: now, mailAt: ack, mailNotifiedAt: ack });
  await longer.act("extended");
  check("una prórroga baja la nota y cierra ese mensaje", longer.w.row.mailDismissedAt?.getTime() === ack.getTime() && longer.w.row.status === "sent" && !longer.w.row.noteAt && !longer.w.row.noteAfter, longer.w.row);

  const view = await describeOwnerAction(world("sent", { dueAt: "2027-02-12" }).store, token("cancel"), SECRET, now);
  check("la página sabe que ya no se puede", view?.allowed === false && view.status === "sent" && view.authorityName === "OSE", view);
  check("la vista no muestra ni el texto ni la dirección", !/CUERPO|a@b/.test(JSON.stringify(view)));

  if (failed) {
    console.error(`\n❌ ${failed} fallas`);
    process.exit(1);
  }
  console.log("\n✅ enlaces del dueño");
}
void main();
