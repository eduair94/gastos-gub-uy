/**
 * La nota pública de un pedido que venció sin respuesta.
 *
 *   npx tsx tests/unit/test-info-requests-note.ts
 */
import { buildOverdueNote, noteText, type OverdueNoteInput } from "../../shared/info-requests/note";

let failed = 0;
function check(name: string, condition: boolean, detail: unknown = ""): void {
  if (!condition) failed++;
  (condition ? console.log : console.error)(`  ${condition ? "✓" : "✗"} ${name}${condition ? "" : ` -> ${JSON.stringify(detail)}`}`);
}

const purchase = (compraId: string) => ({
  compraId, releaseId: `adjudicacion-${compraId}`, organism: "Hospital de Prueba", subject: "Insumos", suppliers: ["PROVEEDOR S A"],
  officialUrl: `https://oficial.test/${compraId}`, excessUyu: 123_456.7,
  items: [{ anomalyId: "a", description: "GUANTE", unitPrice: 1234.5, currency: "UYU" }],
});
const input = (extra: Partial<OverdueNoteInput> = {}): OverdueNoteInput => ({
  authorityName: "ASSE", purchases: [purchase("7")], sentAt: new Date("2026-12-28T12:00:00Z"), dueAt: "2027-01-27",
  noteAt: new Date("2027-01-29T12:00:00Z"), status: "overdue", ...extra,
});

console.log("🧪 nota sin respuesta");
const note = buildOverdueNote(input());
const text = noteText(note).replaceAll("\u00A0", " ");
check("el título dice el problema", note.title === "ASSE no respondió un pedido de información pública", note.title);
check("dice cuándo se pidió, cuándo venció y hasta cuándo se miró", ["28 de diciembre de 2026", "27 de enero de 2027", "29 de enero de 2027"].every(d => note.lead.includes(d)), note.lead);
check("da el precio, la diferencia y la ficha oficial", ["$ 1.234,50", "$ 123.457", "https://oficial.test/7"].every(x => text.includes(x)), text);
check("cita los dos artículos", text.includes("veinte días hábiles") && text.includes("éste podrá acceder a la información respectiva") && text.includes("Artículo 15") && text.includes("Artículo 18"));
check("dice lo que no se sabe", text.includes("error de carga"));
check("no nombra al proveedor", !text.includes("PROVEEDOR"));
check("no acusa", !/irregular|fraude|sobreprecio|corrup|delito|il[ií]cit/i.test(text), text);
check("una compra va en singular y dos en plural", note.lead.includes("una compra") && buildOverdueNote(input({ purchases: [purchase("7"), purchase("8")] })).lead.includes("2 compras"));

const longer = buildOverdueNote(input({ extended: true }));
check("una prórroga vencida se dice", longer.lead.includes("prórroga") && !noteText(longer).includes("No recibimos un pedido de prórroga"), longer.lead);

const cases = [["answered", "respondió"], ["denied", "negó"], ["redirected", "derivó"]] as const;
for (const [status, verb] of cases) {
  const late = buildOverdueNote(input({ status, repliedAt: new Date("2027-02-03T15:00:00Z") }));
  check(`${status}: el título y el aviso cambian`, !late.title.includes("no respondió") && late.update!.includes(verb) && late.update!.includes("3 de febrero de 2027"), late);
}
check("sin respuesta no hay aviso de cambio", note.update === null);

if (failed) {
  console.error(`\n❌ ${failed} fallas`);
  process.exit(1);
}
console.log("\n✅ nota sin respuesta");
