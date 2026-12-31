/**
 * Lo que la ficha muestra de un pedido del sitio.
 *
 *   npx tsx tests/unit/test-info-request-public.ts
 */
import { exampleNote, publicInfoRequest, publicNote } from "../../app/server/utils/info-request-public";
import { REQUEST_STATUSES } from "../../shared/info-requests/state";
import type { IInfoRequest } from "../../shared/models/info_request";

let failed = 0;
function check(name: string, condition: boolean, detail: unknown = ""): void {
  if (!condition) failed++;
  (condition ? console.log : console.error)(`  ${condition ? "✓" : "✗"} ${name}${condition ? "" : ` -> ${JSON.stringify(detail)}`}`);
}
const row = (status: IInfoRequest["status"]): IInfoRequest => ({
  authorityKey: "66", authorityName: "OSE", channel: "email", address: "PRIVADO", title: "T", body: "PRIVADO", lastError: "PRIVADO", status,
  createdAt: new Date(), sentAt: new Date("2027-01-13T13:00:00Z"), dueAt: "2027-02-12", purchases: [],
});

console.log("🧪 pedido en la ficha");
const shown = REQUEST_STATUSES.filter(s => publicInfoRequest(row(s)) !== null);
check("sólo se ven los pedidos que salieron", shown.join() === "sent,answered,denied,redirected,overdue", shown);
const seen = publicInfoRequest(row("sent"))!;
check("muestra nueve datos y ninguno interno", Object.keys(seen).sort().join() === "authorityName,channel,dueAt,expired,externalUrl,findings,noteId,sentAt,status" && !JSON.stringify(seen).includes("PRIVADO"), seen);
check("sin pedido no hay nada", publicInfoRequest(null) === null);

const NOW = new Date("2027-02-17T12:00:00Z");
console.log("🧪 respuesta en la ficha");
const finding = (compraId: string) => ({ compraId, releaseId: "PRIVADO", anomalyId: "PRIVADO", item: "GUANTE", cause: "error-carga" as const, quote: `cita ${compraId}` });
const replied = (status: IInfoRequest["status"], kind: "respondio" | "nego", extra: object = {}): IInfoRequest => ({
  ...row(status), replies: [{ at: new Date("2027-02-10T12:00:00Z"), from: "PRIVADO", kind, attachments: 1, unread: 0, model: "PRIVADO", findings: [finding("7"), finding("8")], visibleAt: new Date("2027-02-12T12:00:00Z"), ...extra }],
});
const answer = publicInfoRequest(replied("answered", "respondio"), "7", NOW)!;
check("muestra las citas de esa compra y nada interno", answer.findings.map(f => f.quote).join() === "cita 7" && !JSON.stringify(answer).includes("PRIVADO"), answer);
check("antes de las 24 horas y frenadas no se ven", [{ visibleAt: undefined }, { visibleAt: new Date("2027-02-18T12:00:00Z") }, { heldAt: NOW }].every(x => publicInfoRequest(replied("answered", "respondio", x), "7", NOW)!.findings.length === 0));
check("«negó» espera el aviso al dueño", publicInfoRequest(replied("denied", "nego", { visibleAt: undefined }), "7", NOW)!.status === "answered" && publicInfoRequest(replied("denied", "nego"), "7", NOW)!.status === "denied");
check("lo que marcó el dueño a mano se ve enseguida", publicInfoRequest(row("denied"), "7", NOW)!.status === "denied");

console.log("🧪 nota pública");
const bought = (compraId: string, supplier: string) => ({
  compraId, releaseId: `adjudicacion-${compraId}`, organism: "OSE Sur", suppliers: [supplier], officialUrl: `https://oficial.test/${compraId}`, excessUyu: 50_000,
  items: [{ anomalyId: "a", description: "GUANTE", unitPrice: 10, currency: "UYU" }],
});
const noteRow = (status: IInfoRequest["status"], extra: Partial<IInfoRequest> = {}) => ({
  ...row(status), _id: "65f000000000000000000001", noteAt: new Date("2027-02-16T15:00:00Z"), overdueReason: "PRIVADO", mail: [{ from: "PRIVADO", at: new Date("2027-01-05T12:00:00Z"), hidden: true }], mailDismissedAt: new Date("2027-01-05T12:00:00Z"), mailCheckedAt: new Date("2027-02-17T11:00:00Z"),
  purchases: [bought("7", "PRIVADO"), bought("8", "PRIVADO")], notePurchases: [bought("7", "PRIVADO")],
  ...extra,
});
const visible = REQUEST_STATUSES.filter(s => publicNote(noteRow(s)) !== null);
check("la nota se ve vencida o contestada", visible.join() === "answered,denied,redirected,overdue", visible);
check("la nota de ejemplo se declara y no va a periodistas", exampleNote().example === true && !exampleNote().press && exampleNote().note.title.startsWith("Organismo de ejemplo"));
check("sin publicar no hay nota", publicNote(noteRow("overdue", { noteAt: undefined })) === null);
check("retirada no se ve, y la ficha tampoco dice que no contestó", publicNote(noteRow("overdue", { noteHeldAt: new Date() })) === null && publicInfoRequest(noteRow("overdue", { noteHeldAt: new Date() })) === null);
check("la ficha enlaza la nota", publicInfoRequest(noteRow("overdue"))!.noteId === "65f000000000000000000001");
const pub = publicNote(noteRow("overdue"))!;
check("la nota no filtra nada interno ni al proveedor", !JSON.stringify(pub).includes("PRIVADO"), pub);
check("lleva sólo las compras elegidas al publicar", pub.note.purchases.map(p => p.compraId).join() === "7");
const press = (status: IInfoRequest["status"], extra: Partial<IInfoRequest> = {}) => publicNote(noteRow(status, extra), NOW)!.press;
const mailAt = new Date("2027-02-17T08:00:00Z");
const mail = [{ from: "ose.test", at: mailAt, hidden: false }];
check("los periodistas la reciben con el buzón leído y sin mensajes", press("overdue"));
check("esperan si llegó un mensaje, hasta que el dueño lo descarta", !press("overdue", { mail }) && press("overdue", { mail, mailDismissedAt: mailAt }) && !press("overdue", { mail, mailDismissedAt: new Date("2027-02-16T08:00:00Z") }));
check("esperan si hace dos días que no se lee el buzón", !press("overdue", { mailCheckedAt: new Date("2027-02-15T11:00:00Z") }) && !press("overdue", { mailCheckedAt: undefined }));
check("esperan si hubo un mes sin leer el buzón", !press("overdue", { mailGap: true }));
check("con respuesta ya no va a periodistas", !press("answered"));

if (failed) {
  console.error(`\n❌ ${failed} fallas`);
  process.exit(1);
}
console.log("\n✅ pedido en la ficha");
