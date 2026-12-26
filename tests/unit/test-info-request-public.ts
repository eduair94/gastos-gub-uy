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
check("muestra siete datos y ninguno interno", Object.keys(seen).sort().join() === "authorityName,channel,dueAt,externalUrl,noteId,sentAt,status" && !JSON.stringify(seen).includes("PRIVADO"), seen);
check("sin pedido no hay nada", publicInfoRequest(null) === null);

console.log("🧪 nota pública");
const noteRow = (status: IInfoRequest["status"], extra: Partial<IInfoRequest> = {}) => ({
  ...row(status), _id: "65f000000000000000000001", noteAt: new Date("2027-02-16T15:00:00Z"), overdueReason: "PRIVADO",
  purchases: [
    { compraId: "7", releaseId: "adjudicacion-7", organism: "OSE Sur", suppliers: ["PRIVADO"], officialUrl: "https://oficial.test/7", excessUyu: 50_000, items: [{ anomalyId: "a", description: "GUANTE", unitPrice: 10, currency: "UYU" }] },
    { compraId: "8", releaseId: "adjudicacion-8", organism: "OSE Sur", suppliers: [], officialUrl: "https://oficial.test/8", excessUyu: 50_000, items: [] },
  ],
  ...extra,
});
const visible = REQUEST_STATUSES.filter(s => publicNote(noteRow(s)) !== null);
check("la nota se ve vencida o contestada", visible.join() === "answered,denied,redirected,overdue", visible);
check("la nota de ejemplo se declara y no va a periodistas", exampleNote().example === true && !exampleNote().press && exampleNote().note.title.startsWith("Organismo de ejemplo"));
check("sin publicar no hay nota", publicNote(noteRow("overdue", { noteAt: undefined })) === null);
check("retirada no se ve ni se enlaza", publicNote(noteRow("overdue", { noteHeldAt: new Date() })) === null && publicInfoRequest(noteRow("overdue", { noteHeldAt: new Date() }))!.noteId === null);
check("la ficha enlaza la nota", publicInfoRequest(noteRow("overdue"))!.noteId === "65f000000000000000000001");
const pub = publicNote(noteRow("overdue", { notePurchases: ["7"] }))!;
check("la nota no filtra nada interno ni al proveedor", !JSON.stringify(pub).includes("PRIVADO"), pub);
check("lleva sólo las compras elegidas al publicar", pub.note.purchases.map(p => p.compraId).join() === "7");
check("los periodistas esperan si llegó un mensaje o hay respuesta", publicNote(noteRow("overdue"))!.press && !publicNote(noteRow("overdue", { replyNoticeAt: new Date() }))!.press && !publicNote(noteRow("answered"))!.press);

if (failed) {
  console.error(`\n❌ ${failed} fallas`);
  process.exit(1);
}
console.log("\n✅ pedido en la ficha");
