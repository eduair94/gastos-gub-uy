/**
 * Reglas de los pedidos automáticos de información (issue #30).
 *
 *   npx tsx tests/unit/test-info-requests-rules.ts
 */
import { buildAnomalyRequest, INFO_REQUEST_TOPIC_KEYS } from "../../shared/info-request";
import { REQUEST_AUTHORITIES, requestAuthorityKey, type RequestAuthority } from "../../shared/info-requests/authorities";
import { addBusinessDays, isBusinessDay, nextSendSlot, uruguayClock } from "../../shared/info-requests/deadline";
import { type Candidate, mergePurchases, planRequests, type PriorRequest, qualifies, type RequestPurchase } from "../../shared/info-requests/select";
import { nextStatus, type RequestStatus } from "../../shared/info-requests/state";

let failed = 0;
function check(name: string, condition: boolean, detail: unknown = ""): void {
  if (!condition) failed++;
  (condition ? console.log : console.error)(`  ${condition ? "✓" : "✗"} ${name}${condition ? "" : ` -> ${JSON.stringify(detail)}`}`);
}

const now = new Date("2027-01-13T12:00:00Z");
const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000);
const daysAgo = (d: number) => hoursAgo(d * 24);

function purchase(compraId: string, excessUyu: number, item = "ARTICULO"): RequestPurchase {
  return {
    compraId,
    releaseId: `adjudicacion-${compraId}`,
    organism: "Hospital Pasteur",
    subject: "MATERIAL MEDICO",
    suppliers: ["PROVEEDOR S A"],
    officialUrl: `https://www.comprasestatales.gub.uy/consultas/detalle/id/${compraId}`,
    excessUyu,
    items: [{ anomalyId: `${compraId}-${item}`, description: item, unitPrice: 1234.5, currency: "UYU" }],
  };
}
const candidate = (authorityKey: string, compraId: string, excess: number, item?: string): Candidate => ({ authorityKey, purchase: purchase(compraId, excess, item) });

console.log("🧪 autoridad");
check("una unidad responde por su inciso", requestAuthorityKey("29-6") === "29");
check("las cámaras y su comisión son cuerpos distintos", requestAuthorityKey("1-3") === "1-3");
check("la Junta no es la Intendencia", requestAuthorityKey("98-2") === "98-2");
check("sin organismo no hay autoridad", requestAuthorityKey(null) === null && requestAuthorityKey("") === null);

console.log("🧪 filtro");
const base = { price: 200, ceiling: 100, excessUyu: 20_000, scoredAt: hoursAgo(48), versionMatches: true };
check("entra en el límite exacto", qualifies(base, now));
check("menos del doble no entra", !qualifies({ ...base, price: 199 }, now));
check("menos de $ 20.000 no entra", !qualifies({ ...base, excessUyu: 19_999 }, now));
check("sin conversión a pesos no entra", !qualifies({ ...base, excessUyu: null }, now));
check("un veredicto reciente espera", !qualifies({ ...base, scoredAt: hoursAgo(47) }, now));
check("sin fecha de veredicto no entra", !qualifies({ ...base, scoredAt: null }, now));
check("un veredicto de otra versión no entra", !qualifies({ ...base, versionMatches: false }, now));
check("un techo en cero no entra", !qualifies({ ...base, ceiling: 0 }, now));

console.log("🧪 agrupación y topes");
const merged = mergePurchases([candidate("29", "1", 30_000, "A"), candidate("29", "1", 25_000, "B")]);
check("dos artículos de una compra van juntos", merged.length === 1 && merged[0]!.purchase.items.length === 2 && merged[0]!.purchase.excessUyu === 55_000, merged);

const row = (name: string, extra: Partial<RequestAuthority> = {}): RequestAuthority => ({ name, channel: "email", address: "a@b.gub.uy", sourceUrl: "https://b.gub.uy", verifiedAt: "2026-12-25", ...extra });
const authorities: Record<string, RequestAuthority> = { 29: row("ASSE", { trial: true }), 66: row("OSE"), 12: row("MSP"), 3: row("MDN"), 27: row("INAU"), 4: row("Interior", { channel: "saip", address: undefined }) };
const plan = (list: Candidate[], prior: PriorRequest[] = []) => planRequests(list, prior, authorities, now);
const prior = (authorityKey: string, status: RequestStatus, days: number): PriorRequest => ({ authorityKey, status, createdAt: daysAgo(days) });

const six = [1, 2, 3, 4, 5, 6].map(n => candidate("66", String(n), n * 30_000));
check("cinco compras por pedido, las de mayor exceso", plan(six)[0]?.purchases.map(p => p.compraId).join() === "6,5,4,3,2", plan(six));
check("un pedido por autoridad cada 30 días", plan(six, [prior("66", "answered", 29)]).length === 0 && plan(six, [prior("66", "answered", 31)]).length === 1);
const four = ["66", "12", "3", "27"].map((k, i) => candidate(k, String(i), 30_000 + i));
check("tres pedidos por semana, primero el mayor exceso", plan(four).map(r => r.authorityKey).join() === "27,3,12", plan(four));
check("un pedido abierto frena a su autoridad, tenga la edad que tenga", (["scheduled", "sending", "uncertain", "needs_owner"] as const).every(s => plan(six, [prior("66", s, 90)]).length === 0));
check("los 30 días cuentan desde el último envío, no desde la creación", plan(six, [{ ...prior("66", "sent", 90), sentAt: daysAgo(5) }]).length === 0);
check("un pedido liberado gasta el tope de la semana", plan([four[0]!], ["12", "3", "27"].map(k => prior(k, "scheduled", 60))).length === 0
  && plan([four[0]!], ["12", "3", "27"].map(k => ({ ...prior(k, "sent", 60), sentAt: daysAgo(2) }))).length === 0);
check("los pedidos de la semana ya gastaron el tope", plan([four[0]!], ["12", "3", "27"].map(k => prior(k, "sent", 2))).length === 0);
check("un cancelado no gasta el tope", plan([four[0]!], ["66", "12", "3"].map(k => prior(k, "cancelled", 2))).length === 1);
check("un rebotado no gasta el tope de los demás", plan([four[0]!], ["12", "3", "27"].map(k => prior(k, "failed", 2))).length === 1);
check("un rebotado frena a su autoridad hasta que lo liberen", plan([four[0]!], [prior("66", "failed", 90)]).length === 0);
check("sin canal de correo no hay pedido", plan([candidate("4", "1", 90_000), candidate("99", "2", 90_000)]).length === 0);

const asse = [candidate("29", "1", 90_000), candidate("29", "2", 80_000)];
check("la prueba lleva una sola compra", plan(asse)[0]?.purchases.length === 1);
check("la prueba abierta frena el resto", (["scheduled", "sent", "overdue", "uncertain"] as const).every(s => plan(asse, [prior("29", s, 90)]).length === 0));
check("una respuesta libera el resto", (["answered", "denied", "redirected"] as const).every(s => plan(asse, [prior("29", s, 31)])[0]?.purchases.length === 2));
check("una prueba cancelada se puede repetir", plan(asse, [prior("29", "cancelled", 1)])[0]?.purchases.length === 1);

console.log("🧪 días hábiles");
check("Año Nuevo, carnaval y turismo no son hábiles", ["2027-01-01", "2027-02-08", "2027-02-09", "2027-03-24", "2027-03-26"].every(d => !isBusinessDay(d)));
check("el 18 de mayo martes se corre al lunes", !isBusinessDay("2027-05-17") && isBusinessDay("2027-05-18"));
check("el fin de semana no es hábil", !isBusinessDay("2027-01-09") && isBusinessDay("2027-01-11"));
check("veinte días hábiles saltean Año Nuevo y Reyes", addBusinessDays("2026-12-28", 20) === "2027-01-27", addBusinessDays("2026-12-28", 20));
check("el reloj es el de Uruguay", JSON.stringify(uruguayClock(new Date("2027-01-13T01:30:00Z"))) === JSON.stringify({ day: "2027-01-12", hour: 22 }));
const slot = (iso: string) => nextSendSlot(new Date(iso)).toISOString();
check("sale en la primera hora después de las 24", slot("2027-01-12T12:00:30Z") === "2027-01-13T13:00:00.000Z", slot("2027-01-12T12:00:30Z"));
check("avisado un viernes, sale el lunes a las 9", slot("2027-01-08T12:00:30Z") === "2027-01-11T12:00:00.000Z", slot("2027-01-08T12:00:30Z"));
check("avisado un sábado, sale el lunes a las 9", slot("2026-12-26T12:00:30Z") === "2026-12-28T12:00:00.000Z", slot("2026-12-26T12:00:30Z"));
check("después de las 17, sale al otro día", slot("2027-01-12T20:00:30Z") === "2027-01-14T12:00:00.000Z", slot("2027-01-12T20:00:30Z"));

console.log("🧪 estados");
check("se cancela antes de salir y nunca después", nextStatus("scheduled", "cancel") === "cancelled" && nextStatus("sending", "cancel") === null && nextStatus("sent", "cancel") === null);
check("la prórroga sigue en plazo", nextStatus("sent", "extended") === "sent");
check("un dudoso se confirma o se descarta", nextStatus("uncertain", "delivered") === "sent" && nextStatus("uncertain", "bounced") === "failed");
check("un rebote se marca después del envío", nextStatus("sent", "bounced") === "failed");
check("una respuesta tardía cierra el vencido", nextStatus("overdue", "answered") === "answered");
check("un cancelado no revive", (["answered", "delivered", "overdue"] as const).every(a => nextStatus("cancelled", a) === null));

console.log("🧪 texto");
const long = Array.from({ length: 5 }, (_, i) => ({ ...purchase(`90${i}`, 1), subject: "palabra ".repeat(200), suppliers: ["EMPRESA ".repeat(100)] }));
const letter = buildAnomalyRequest("Administración de Servicios de Salud del Estado", long);
check("nombra cada compra, artículo y ficha", long.every(p => letter.body.includes(p.compraId) && letter.body.includes(p.officialUrl)) && letter.body.split("ARTICULO").length === 6, letter.body);
check("pide cinco documentos", /\n5\. /.test(letter.body) && !/\n6\. /.test(letter.body));
check("cita la ley y el plazo", letter.body.includes("18.381") && letter.body.includes("veinte días hábiles"));
check("no acusa a nadie", !/anomal|sobreprecio|irregular/i.test(letter.title + letter.body));
check("no deja huecos", !/undefined|null|NaN/.test(letter.title + letter.body));
check("muestra el precio publicado", letter.body.includes("$ 1.234,50"), letter.body.slice(0, 900));
check("una compra va en singular", buildAnomalyRequest("OSE", [purchase("7", 1)]).title.endsWith("compra N.º 7"));
check("el panel de los lectores no cambia", INFO_REQUEST_TOPIC_KEYS.length === 6);

console.log("🧪 registro");
check("ASSE empieza con una prueba", REQUEST_AUTHORITIES["29"]?.trial === true);
for (const [key, a] of Object.entries(REQUEST_AUTHORITIES)) {
  check(`${key} tiene canal verificado`, (a.channel !== "email" || /^[^\s@]+@[^\s@]+\.[a-z]+$/.test(a.address ?? "")) && a.sourceUrl.startsWith("https://") && /^\d{4}-\d\d-\d\d$/.test(a.verifiedAt), a);
}

if (failed) {
  console.error(`\n❌ ${failed} fallas`);
  process.exit(1);
}
console.log("\n✅ reglas de pedidos");
