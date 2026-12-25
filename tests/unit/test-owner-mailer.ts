/**
 * El correo del dueño para los pedidos de información: qué cuenta como enviado y qué no.
 *
 *   npx tsx tests/unit/test-owner-mailer.ts
 */
import { classifySmtpError, createOwnerMailer, ownerIdentityFromEnv, signLetter } from "../../src/services/owner-mailer";

let failed = 0;
function check(name: string, condition: boolean, detail: unknown = ""): void {
  if (!condition) failed++;
  (condition ? console.log : console.error)(`  ${condition ? "✓" : "✗"} ${name}${condition ? "" : ` -> ${JSON.stringify(detail)}`}`);
}
const smtp = (fields: Record<string, unknown>) => classifySmtpError(Object.assign(new Error("texto con datos PRIVADOS"), fields));

console.log("🧪 correo del dueño");
check("el servidor dijo que no", ([{ responseCode: 550, command: "DATA" }, { responseCode: 421 }]).every(e => smtp(e).outcome === "rejected"));
check("falla antes de mandar el mensaje", ["EDNS", "EAUTH", "ENOAUTH", "EENVELOPE", "ECONFIG"].every(code => smtp({ code }).outcome === "rejected"));
// nodemailer marca `command: "CONN"` en todo corte de red, también a mitad del mensaje.
check("un corte de red no dice si salió", [{ code: "ETIMEDOUT", command: "CONN" }, { code: "ESOCKET", command: "CONN" }, { code: "ECONNECTION", command: "CONN" }].every(e => smtp(e).outcome === "unknown"));
check("una respuesta 250 rara no es un rechazo", smtp({ code: "EPROTOCOL", responseCode: 250 }).outcome === "unknown");
check("un error sin datos no dice si salió", smtp({}).outcome === "unknown" && classifySmtpError(undefined).outcome === "unknown");
check("el código no arrastra el mensaje", !JSON.stringify([smtp({ code: "EAUTH", response: "535 PRIVADOS" }), smtp({})]).includes("PRIVADOS"));

const env = { INFO_REQUESTS_OWNER_NAME: "Nombre Prueba", INFO_REQUESTS_OWNER_ID: "1.234.567-8", INFO_REQUESTS_OWNER_ADDRESS: "Calle 1", INFO_REQUESTS_OWNER_CONTACT: "099 000 000" };
const identity = ownerIdentityFromEnv(env)!;
check("lee la identidad", identity.name === "Nombre Prueba" && identity.idNumber === "1.234.567-8");
check("sin un dato no hay identidad", Object.keys(env).every(key => ownerIdentityFromEnv({ ...env, [key]: " " }) === null));
const letter = signLetter("Cuerpo", identity);
check("la carta lleva los cuatro datos", letter.startsWith("Cuerpo") && Object.values(identity).every(v => letter.includes(v)), letter);
check("un salto de línea no agrega renglones", !signLetter("C", ownerIdentityFromEnv({ ...env, INFO_REQUESTS_OWNER_NAME: "A\nB" })!).includes("A\nB"));
check("sin SMTP no hay correo", createOwnerMailer({ ...env }) === null);

if (failed) {
  console.error(`\n❌ ${failed} fallas`);
  process.exit(1);
}
console.log("\n✅ correo del dueño");
