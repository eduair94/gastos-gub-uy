/**
 * El historial público de pedidos enviados.
 *
 *   npx tsx tests/unit/test-info-request-ledger.ts
 */
import { ledgerIndex, type LedgerIndexRow, ledgerRequest, ledgerStatus } from "../../app/server/utils/info-request-ledger";
import { REQUEST_STATUSES } from "../../shared/info-requests/state";
import type { IInfoRequest } from "../../shared/models/info_request";

let failed = 0;
function check(name: string, condition: boolean, detail: unknown = ""): void {
  if (!condition) failed++;
  (condition ? console.log : console.error)(`  ${condition ? "✓" : "✗"} ${name}${condition ? "" : ` -> ${JSON.stringify(detail)}`}`);
}
const NOW = new Date("2027-02-17T12:00:00Z");
let next = 0;
const row = (status: IInfoRequest["status"], extra: Partial<IInfoRequest> = {}): IInfoRequest & { _id: string } => ({
  _id: String(++next).padStart(24, "0"), authorityKey: "66", authorityName: "OSE", channel: "email", address: "PRIVADO", title: "PRIVADO", body: "PRIVADO",
  lastError: "PRIVADO", overdueReason: "PRIVADO", mail: [{ from: "PRIVADO", at: NOW, hidden: false }], status,
  createdAt: NOW, mailDismissedAt: NOW, mailCheckedAt: NOW, sentAt: new Date("2027-02-01T13:00:00Z"), dueAt: "2027-03-02",
  purchases: ["7", "8"].map(compraId => ({
    compraId, releaseId: `adjudicacion-${compraId}`, organism: "OSE Sur", suppliers: ["PRIVADO"], officialUrl: "PRIVADO", excessUyu: 5,
    items: [{ anomalyId: "PRIVADO", description: "GUANTE", unitPrice: 10, currency: "UYU" }],
  })),
  ...extra,
});
const reply = (kind: "respondio" | "nego", visibleAt?: Date) => ({
  at: NOW, from: "PRIVADO", kind, attachments: 0, unread: 0, model: "PRIVADO", visibleAt,
  findings: [{ compraId: "7", releaseId: "PRIVADO", anomalyId: "PRIVADO", item: "GUANTE", cause: "error-carga" as const, quote: "cita" }],
});
const status = (s: IInfoRequest["status"], extra: Partial<IInfoRequest> = {}) => ledgerStatus(row(s, extra), NOW);
const PAST = "2027-02-16";
const SHOWN = new Date("2027-02-16T12:00:00Z");

console.log("🧪 estado en el historial");
const listed = REQUEST_STATUSES.filter(s => status(s) !== null);
check("sólo entran los que salieron", listed.join() === "sent,answered,denied,redirected,overdue", listed);
check("sin fecha de envío no entra", status("sent", { sentAt: undefined }) === null);
check("el último día sigue en plazo y al otro día venció", status("sent", { dueAt: "2027-02-17" }) === "sent" && status("sent", { dueAt: PAST }) === "expired");
check("con la nota retirada dice que venció, no que falta la respuesta", status("overdue", { dueAt: PAST }) === "overdue" && status("overdue", { dueAt: PAST, noteHeldAt: NOW }) === "expired");
check("con un mensaje sin decidir o el buzón sin leer, tampoco lo afirma", [{ mailDismissedAt: undefined }, { mailGap: true }, { mailCheckedAt: new Date("2027-02-15T11:00:00Z") }].every(x => status("overdue", { dueAt: PAST, ...x }) === "expired"));
check("«negó» espera el aviso al dueño", status("denied", { replies: [reply("nego")] }) === "answered" && status("denied", { replies: [reply("nego", SHOWN)] }) === "denied");


console.log("🧪 un pedido del historial");
const seen = ledgerRequest(row("answered", { repliedAt: NOW, replies: [reply("respondio", SHOWN)] }), NOW)!;
check("nada interno, ni el proveedor", !JSON.stringify(seen).includes("PRIVADO") && !JSON.stringify(seen).includes("cita"), seen);
check("sus campos son éstos", Object.keys(seen).sort().join() === "authorityName,channel,dueAt,extended,externalUrl,noteId,purchases,repliedAt,sentAt,status", Object.keys(seen));
check("la causa va en su compra", seen.purchases[0]!.causes.join() === "error-carga" && seen.purchases[1]!.causes.length === 0, seen.purchases);
check("una respuesta frenada o sin avisar no muestra la causa", [undefined, new Date("2027-02-18T12:00:00Z")].every(at => ledgerRequest(row("answered", { replies: [reply("respondio", at)] }), NOW)!.purchases[0]!.causes.length === 0));
check("sin respuesta vigente no hay fecha de respuesta", ledgerRequest(row("sent", { repliedAt: NOW }), NOW)!.repliedAt === null);

console.log("🧪 totales, filtros y páginas");
const day = (n: number) => new Date(Date.UTC(2027, 1, n));
const rows = [
  row("sent", { sentAt: day(1) }),
  row("sent", { sentAt: day(3), dueAt: PAST, authorityKey: "3", authorityName: "Defensa" }),
  row("answered", { sentAt: day(2) }),
  row("overdue", { sentAt: day(4), dueAt: PAST }),
  row("scheduled", { sentAt: undefined }),
  row("failed"),
] as LedgerIndexRow[];
const id = (i: number) => String(rows[i]!._id);
const all = ledgerIndex(rows, { page: 1, limit: 20 }, NOW);
check("cuenta los enviados", JSON.stringify(all.totals) === JSON.stringify({ requests: 4, purchases: 8, waiting: 1, late: 2, replied: 1 }), all.totals);
check("los tres grupos suman el total", all.totals.waiting + all.totals.late + all.totals.replied === all.totals.requests);
check("del más nuevo al más viejo", all.ids.join() === [3, 1, 2, 0].map(id).join(), all.ids);
check("los organismos, por nombre", JSON.stringify(all.authorities) === JSON.stringify([{ key: "3", name: "Defensa", requests: 1 }, { key: "66", name: "OSE", requests: 3 }]), all.authorities);
const late = ledgerIndex(rows, { group: "late", authority: "66", page: 1, limit: 20 }, NOW);
check("los filtros se combinan y no tocan los totales", late.ids.join() === id(3) && late.pagination.total === 1 && late.totals.requests === 4, late);
const second = ledgerIndex(rows, { page: 2, limit: 3 }, NOW);
check("la segunda página trae el resto", second.ids.join() === id(0) && second.pagination.totalPages === 2, second);

if (failed) {
  console.error(`\n❌ ${failed} fallaron`);
  process.exit(1);
}
console.log("\n✅ historial de pedidos");
