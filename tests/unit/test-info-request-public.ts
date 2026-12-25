/**
 * Lo que la ficha muestra de un pedido del sitio.
 *
 *   npx tsx tests/unit/test-info-request-public.ts
 */
import { publicInfoRequest } from "../../app/server/utils/info-request-public";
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
check("muestra seis datos y ninguno interno", Object.keys(seen).sort().join() === "authorityName,channel,dueAt,externalUrl,sentAt,status" && !JSON.stringify(seen).includes("PRIVADO"), seen);
check("sin pedido no hay nada", publicInfoRequest(null) === null);

if (failed) {
  console.error(`\n❌ ${failed} fallas`);
  process.exit(1);
}
console.log("\n✅ pedido en la ficha");
