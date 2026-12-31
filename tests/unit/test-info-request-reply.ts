/**
 * Qué se acepta de la respuesta de un organismo antes de publicarla.
 *
 *   npx tsx tests/unit/test-info-request-reply.ts
 */
import { namesPurchase, redact, replyText, verifyReading } from "../../shared/info-requests/reply";
import type { RequestPurchase } from "../../shared/info-requests/select";
import { createReplyReader, isReceipt } from "../../src/jobs/info-requests/reader";
import type { StoredRequest } from "../../src/jobs/info-requests/run";
import type { ReplyMail } from "../../src/services/owner-mailbox";

let failed = 0;
function check(name: string, condition: boolean, detail: unknown = ""): void {
  if (!condition) failed++;
  (condition ? console.log : console.error)(`  ${condition ? "✓" : "✗"} ${name}${condition ? "" : ` -> ${JSON.stringify(detail)}`}`);
}

const IDENTITY = { name: "Juan Pérez Gómez", idNumber: "1.234.567-8", address: "Calle Falsa 123, Montevideo", contact: "juan@correo.test" };
const purchase = (compraId: string, ...items: string[]): RequestPurchase => ({
  compraId, releaseId: `adjudicacion-${compraId}`, organism: "OSE", suppliers: [], officialUrl: "u", excessUyu: 1,
  items: items.map(i => ({ anomalyId: `${compraId}-${i}`, description: i, unitPrice: 10, currency: "UYU" })),
});
const PURCHASES = [purchase("1300001", "GUANTE"), purchase("1300002", "JERINGA", "AGUJA")];
const LETTER = "Si el precio publicado tiene un error de carga, el documento que lo corrige.";
const QUOTE = "el precio unitario publicado corresponde a la caja de cien unidades";
const TEXT = `Se informa que ${QUOTE}.\nSe remite copia de la documentación solicitada.\n${LETTER}`;
const SENT = "Se remite copia de la documentación solicitada";

console.log("🧪 el mensaje citado");
for (const [name, tail] of [
  ["Gmail", "El lun, 28 dic 2026 a las 9:00, Juan <\njuan@correo.test> escribió:\n> SECRETO"],
  ["Outlook", "De: Juan\nEnviado: lunes\nPara: mesa\nAsunto: x\n\nSECRETO"],
  ["Zimbra", "----- Mensaje original -----\nSECRETO"],
  ["líneas con >", "> SECRETO\n> más"],
] as const) check(`corta el de ${name}`, replyText(`Contestamos.\r\n\r\n${tail}`) === "Contestamos.", replyText(`Contestamos.\n\n${tail}`));

console.log("🧪 datos personales");
const dirty = redact("VISTO: la solicitud de PEREZ GOMEZ, Juan, C.I. 12345678 y 1.234.567-8, con domicilio en CALLE FALSA 123, Montevideo, juan@correo.test, tel. 099 123 456. Firma: 4.321.987-6.", IDENTITY);
check("borra la identidad en cualquier grafía", !/perez|gomez|juan|1\.?234|falsa|099|4\.321/i.test(dirty), dirty);
check("deja precios, compras y expedientes", redact("Compra 1300001, $ 1.234.567,80, expediente 12/001/3/8746/2026", IDENTITY) === "Compra 1300001, $ 1.234.567,80, expediente 12/001/3/8746/2026", redact("Compra 1300001, $ 1.234.567,80, expediente 12/001/3/8746/2026", IDENTITY));

console.log("🧪 citas");
const finding = (extra: object = {}) => ({ compraId: "1300001", item: 1, cause: "producto-distinto", quote: QUOTE, ...extra });
const verify = (f: object, kind = "respondio", kindQuote = SENT) => verifyReading({ kind, kindQuote, findings: [f] }, TEXT, LETTER, PURCHASES);
check("acepta una cita textual, aunque cambien tildes y espacios", verify(finding({ quote: QUOTE.replace("publicado", "publicado\n ").toUpperCase() })).findings.length === 1);
check("rechaza una cita inventada", verify(finding({ quote: "el organismo admite que pagó de más por cada guante" })).findings.length === 0);
check("rechaza una cita de nuestra propia carta", verify(finding({ quote: "Si el precio publicado tiene un error de carga" })).findings.length === 0);
check("rechaza una compra que no se pidió y una causa inventada", verify(finding({ compraId: "999" })).findings.length === 0 && verify(finding({ cause: "corrupcion" })).findings.length === 0);
check("con dos artículos exige decir cuál", verify(finding({ compraId: "1300002", item: null })).findings.length === 0 && verify(finding({ compraId: "1300002", item: 2 })).findings[0]?.anomalyId === "1300002-AGUJA");
check("sin una cita para el tipo, no se sabe qué dijo", verify(finding(), "nego", "Se deniega la solicitud por reservada").kind === "sin-leer" && verify(finding(), "otro").kind === "sin-leer");
check("una negativa no lleva citas de precio", verify(finding(), "nego").findings.length === 0);
check("reconoce el número entero de la compra", namesPurchase("compra N.º 1300001.", PURCHASES) && !namesPurchase("RUT 213000015555", PURCHASES));

async function main() {
  console.log("🧪 acuse");
  const ack = { subject: "Solicitud de acceso a la Información Pública - Trámite: 9945216", text: "Estimado usuario/a, su trámite número 9945216 está siendo procesado con el número de expediente: 12/001/3/8748/2026.", attachments: [] };
  check("reconoce el acuse real del MSP", isReceipt(ack));
  check("una negativa o un adjunto no son un acuse", !isReceipt({ ...ack, text: `${ack.text} Se deniega.` }) && !isReceipt({ ...ack, attachments: [{ filename: "r.pdf", content: Buffer.from("") }] }));

  console.log("🧪 lectura");
  const request = { id: "1", body: LETTER, purchases: PURCHASES } as unknown as StoredRequest;
  const mail = (extra: Partial<ReplyMail> = {}): ReplyMail => ({ from: "ose.test", at: new Date(), inThread: true, subject: "Re", text: `Juan Pérez Gómez: ${TEXT}`, attachments: [], ...extra });
  const prompts: string[] = [];
  const reader = (data: object, file: string | null = null) => createReplyReader(IDENTITY, (p) => {
    prompts.push(p);
    return Promise.resolve({ data, modelUsed: "m" });
  }, () => Promise.resolve(file));
  const good = { kind: "respondio", kindQuote: SENT, findings: [finding()] };
  const read = await reader(good)(mail(), request);
  check("una respuesta clara da su cita", read?.kind === "respondio" && read.findings.length === 1, read);
  check("la IA no recibe la identidad", !/Pérez|Gómez/.test(prompts[0]!), prompts[0]);
  const file = { filename: "x", content: Buffer.from("x") };
  check("un adjunto ilegible queda contado", (await reader(good)(mail({ attachments: [file] }), request))?.unread === 1);
  check("lee la cita de un adjunto", (await reader(good, `Compra 1300001: ${TEXT}`)(mail({ inThread: false, text: "Va adjunto.", attachments: [file] }), request))?.findings.length === 1);
  const paid = prompts.length;
  check("un correo ajeno no se lee ni se paga", await reader(good)(mail({ inThread: false, text: "Turno médico" }), request) === null && prompts.length === paid);
  check("un acuse con adjuntos lo mira el dueño", (await reader({ kind: "acuse", kindQuote: SENT, findings: [] })(mail({ attachments: [file] }), request))?.kind === "sin-leer");

  if (failed) {
    console.error(`\n❌ ${failed} fallas`);
    process.exit(1);
  }
  console.log("\n✅ respuestas de los organismos");
}
void main();
