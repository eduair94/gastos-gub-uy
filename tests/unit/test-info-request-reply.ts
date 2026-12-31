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

check("una respuesta que empieza con «El» no se pierde", replyText("El precio publicado tiene un error de carga.\n\nEl lun, 5 ene 2026 a las 9:00, Juan <a@b.test> escribió:\n> x") === "El precio publicado tiene un error de carga."
  && replyText("El precio tiene un error.\nEl lun, 5 ene 2026, Juan escribió:\nx") === "El precio tiene un error.");

console.log("🧪 datos personales");
for (const text of ["Calle Falsa 123 Montevideo", "calle FALSA N.º 123 de Montevideo", "Falsa Nro. 123", "con domicilio en la calle\nFalsa 123 de esta ciudad"]) {
  check(`borra «${text.replace("\n", " ")}»`, !/falsa|123/i.test(redact(`El señor, ${text}, solicita.`, IDENTITY)), redact(text, IDENTITY));
}
check("una calle con número en el nombre", !/julio|1234/i.test(redact("vive en 18 de Julio N° 1234 apto 5", { ...IDENTITY, address: "18 de Julio 1234 apto 5, Montevideo" })));
for (const address of ["Calle Falsa 1234/502, Montevideo", "Calle Falsa 1234A", "Calle Falsa 1234 Montevideo 11800", "Falsa 1234 bis", "Calle Falsa 1234 entre Uno y Dos", "Av. Falsa esq. Otra 1234"]) {
  const text = redact(address.includes("Otra") ? "vive en Falsa y Otra, 1234 de esta ciudad" : "vive en Falsa Nº 1.234 de esta ciudad", { ...IDENTITY, address });
  check(`borra la calle escrita como «${address}»`, !/falsa|234/i.test(text), text);
}
for (const [address, said] of [["Ruta 3 km 12500, Rincón", "Ruta 3, kilómetro 12.500"], ["Camino Real km 12500", "km. 12.500 del Camino"], ["Ruta 3 km 12500", "RUTA 3 KM 12500"], ["Paraje Falso s/n", "Paraje  Falso"]] as const) {
  const text = redact(`con casa en ${said}, solicita`, { ...IDENTITY, address });
  check(`borra «${said}»`, !/12\.?500|falso/i.test(text), text);
}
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
const publish = (source: string, quote: string) => verifyReading({ kind: "respondio", kindQuote: quote, findings: [finding({ quote })] }, source, LETTER, PURCHASES).findings[0]?.quote;
check("publica el original y no lo que escribió la IA", publish("No, es correcto el precio publicado de $ 1.500.", "No es correcto el precio publicado de $ 1,500") === "No, es correcto el precio publicado de $ 1.500.", publish("No, es correcto el precio publicado de $ 1.500.", "No es correcto el precio publicado de $ 1,500"));
check("completa la frase cortada", publish("Se contesta. No es cierto que\nel precio N.º 1 tenga un error de carga. Fin.", "tenga un error de carga") === "No es cierto que el precio N.º 1 tenga un error de carga."
  && publish("Se contesta. No es cierto que\nel precio N.º 1 tenga un error de carga. Fin.", "el precio N.º 1 tenga un error de carga") === "No es cierto que el precio N.º 1 tenga un error de carga.");
for (const [source, quote] of [
  ["No es exacto, según el Sr. Pérez, que el precio publicado tenga un error de carga.", "que el precio publicado tenga un error de carga"],
  ["No corresponde afirmar respecto de la compra Nro. 1300001 que el precio tenga un error de carga.", "que el precio tenga un error de carga"],
  ["No surge del Exp. Administrativo que el precio tenga un error de carga.", "que el precio tenga un error de carga"],
  ["No es cierto lo siguiente:\n\n- que la compra sea directa.\n\n- que el precio tenga un error de carga.", "que el precio tenga un error de carga"],
  ["No es cierto lo siguiente:\n1) La compra fue directa.\n2) El precio tiene un error de carga.", "El precio tiene un error de carga"],
] as const) {
  const shown = publish(source, quote);
  check(`conserva la negación: «${source.slice(0, 45).replace(/\n/g, " ")}…»`, !!shown?.startsWith("No "), shown);
}
check("dos frases separadas siguen separadas", publish("Se remite la resolución adjunta. El precio cargado corresponde a la caja.", "precio cargado corresponde a la caja") === "El precio cargado corresponde a la caja.");
const started = Date.now();
publish(`${"\n".repeat(30_000)}${`${" ".repeat(40)}\n`.repeat(3_000)}${QUOTE}.`, QUOTE);
replyText("\n".repeat(30_000));
check("miles de renglones vacíos no la traban", Date.now() - started < 2_000, Date.now() - started);
check("una frase demasiado larga no se corta: no se publica", publish(`No ${"y además ".repeat(100)}${QUOTE}.`, QUOTE) === undefined);
check("una negativa no lleva citas de precio", verify(finding(), "nego").findings.length === 0);
check("reconoce el número entero de la compra", namesPurchase("compra N.º 1300001.", PURCHASES) && !namesPurchase("RUT 213000015555", PURCHASES));

async function main() {
  console.log("🧪 acuse");
  const ack = {
    from: "tramitesenlinea.gub.uy", attachments: [],
    text: "Trámite en línea\nSolicitud de acceso a la Información Pública\n\nEstimado usuario/a, su trámite número 9945216 está siendo procesado con\nel número de expediente: 12/001/3/8748/2026.\n\nEste es un correo automático que no recibe respuestas.\nPor consultas diríjase al Organismo donde realizó el trámite.\n\nMinisterio de Salud Pública\nDirección: 18 de Julio 1892\nTeléfono: 1934",
  };
  check("reconoce el acuse real del MSP", isReceipt(ack));
  check("una negativa o un adjunto no son un acuse", !isReceipt({ ...ack, text: `${ack.text} Se deniega.` }) && !isReceipt({ ...ack, attachments: [{ filename: "r.pdf", content: Buffer.from("") }] }));

  for (const text of [
    "su trámite con número de expediente 1/2026 tiene una respuesta disponible. Ingrese al portal para descargarla.",
    "Acusamos recibo de su pedido de acceso a la información. Está publicada en https://ejemplo.test",
    `${ack.text}\nLa respuesta está disponible en el portal.`,
  ]) check(`no es un acuse: «${text.slice(-45)}»`, !isReceipt({ ...ack, text }));
  check("el mismo texto desde otro dominio no es un acuse", !isReceipt({ ...ack, from: "msp.gub.uy" }));

  console.log("🧪 lectura");
  const request = { id: "1", title: "Solicitud de acceso a la información: compras N.º 1300001", body: LETTER, purchases: PURCHASES } as unknown as StoredRequest;
  const mail = (extra: Partial<ReplyMail> = {}): ReplyMail => ({ from: "ose.test", at: new Date(), inThread: true, subject: "Re", text: `Sr. Juan Pérez Gómez:\n${TEXT}`, attachments: [], ...extra });
  const prompts: string[] = [];
  let scans = 0;
  const reader = (data: object, file: string | null = null, scan: () => Promise<string | null> = () => Promise.resolve(null)) => createReplyReader(IDENTITY, (p) => {
    prompts.push(p);
    return Promise.resolve({ data, modelUsed: "m" });
  }, { text: () => Promise.resolve(file), scan: () => (scans++, scan()) });
  const good = { kind: "respondio", kindQuote: SENT, findings: [finding()] };
  const read = await reader(good)(mail(), request);
  check("una respuesta clara da su cita", read?.kind === "respondio" && read.findings.length === 1, read);
  check("la IA no recibe la identidad", !/Pérez|Gómez/.test(prompts[0]!), prompts[0]);
  const file = { filename: "x", content: Buffer.from("x") };
  check("un adjunto ilegible queda contado", (await reader(good)(mail({ attachments: [file] }), request))?.unread === 1);
  check("lee la cita de un adjunto", (await reader(good, `Compra 1300001: ${TEXT}`)(mail({ inThread: false, text: "Va adjunto.", attachments: [file] }), request))?.findings.length === 1);
  const paid = prompts.length;
  check("un correo ajeno no se lee ni se paga", await reader(good)(mail({ inThread: false, text: "Turno médico" }), request) === null && prompts.length === paid);
  scans = 0;
  check("ni se manda a la IA un escaneo ajeno", await reader(good)(mail({ inThread: false, text: "Factura", attachments: [file] }), request) === null && scans === 0 && prompts.length === paid);
  check("lee la cita de un escaneo", (await reader(good, null, () => Promise.resolve(TEXT))(mail({ text: "Va adjunto.", attachments: [file] }), request))?.findings.length === 1 && scans === 1);
  const broken = () => Promise.reject(new Error("429"));
  check("una falla del escaneo se reintenta", await reader(good, null, broken)(mail({ attachments: [file] }), request).then(() => false, () => true));
  check("y después de tres días cuenta como no leído", (await reader(good, null, broken)(mail({ attachments: [file], at: new Date(Date.now() - 4 * 86_400_000) }), request))?.unread === 1);
  const before = prompts.length;
  check("un correo sin texto propio lo mira el dueño", (await reader(good)(mail({ text: "" }), request))?.kind === "sin-leer" && prompts.length === before);
  check("el asunto repetido no prueba nada", (await reader({ kind: "acuse", kindQuote: "Solicitud de acceso a la información: compras", findings: [] })(mail({ subject: "Re: Solicitud de acceso a la información: compras N.º 1300001", text: "Va." }), request))?.kind === "sin-leer");
  const named = "El precio publicado en Falsa corresponde a la caja de cien";
  check("no cita una frase con la calle de quien firma", (await reader({ kind: "respondio", kindQuote: named, findings: [finding({ quote: named })] })(mail({ text: `${named}.` }), request))?.findings.length === 0);
  check("un acuse con adjuntos lo mira el dueño", (await reader({ kind: "acuse", kindQuote: SENT, findings: [] })(mail({ attachments: [file] }), request))?.kind === "sin-leer");

  if (failed) {
    console.error(`\n❌ ${failed} fallas`);
    process.exit(1);
  }
  console.log("\n✅ respuestas de los organismos");
}
void main();
