/**
 * El deploy pasa los datos de los pedidos automáticos de los secretos de GitHub a los dos `.env`.
 *
 * Run: npx tsx tests/unit/info-requests-env.test.ts
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parse } from "dotenv";

const FULL = {
  INFO_REQUESTS_ENABLED: "true",
  INFO_REQUESTS_OWNER_NAME: "Persona de Prueba",
  INFO_REQUESTS_OWNER_ID: "0.000.000-0",
  INFO_REQUESTS_OWNER_ADDRESS: "Calle O'Higgins 1 #2, \"fondo\"",
  INFO_REQUESTS_OWNER_CONTACT: "prueba@example.com",
  INFO_REQUESTS_SMTP_USER: "prueba@example.com",
  INFO_REQUESTS_SMTP_PASS: "abcd efgh ijkl mnop",
  INFO_REQUESTS_LINK_SECRET: "s".repeat(64),
};
const ROOT = "MONGODB_URI='mongodb://x'\n# comentario\nAPP_BASE_URL=https://example.com\n";

async function main(): Promise<void> {
  const { syncEnvs } = await import(pathToFileURL(join(process.cwd(), "scripts/sync-info-requests-env.mjs")).href);

  const full = syncEnvs(FULL, ROOT, "A=1\n");
  const root = parse(full.root);
  assert.equal(full.enabled, true);
  assert.deepEqual(full.missing, []);
  for (const [name, value] of Object.entries(FULL)) assert.equal(root[name], value, name);
  assert.ok(full.root.startsWith(ROOT), "lo que ya estaba no cambia");
  assert.equal(root.INFO_REQUESTS_NOTICE_EMAIL, FULL.INFO_REQUESTS_SMTP_USER, "sin otra dirección, el aviso va al buzón que firma");
  assert.equal(root.INFO_REQUESTS_SMTP_HOST, "smtp.gmail.com");

  const app = parse(full.app);
  assert.deepEqual(app, { A: "1", INFO_REQUESTS_LINK_SECRET: FULL.INFO_REQUESTS_LINK_SECRET }, "la web recibe sólo el secreto de los enlaces");

  const again = syncEnvs(FULL, full.root, full.app);
  assert.equal(again.root, full.root, "otro deploy no duplica líneas");
  assert.equal(again.app, full.app);

  const noId = syncEnvs({ ...FULL, INFO_REQUESTS_OWNER_ID: "" }, ROOT, "");
  assert.equal(noId.enabled, false, "con un dato de menos queda apagado");
  assert.deepEqual(noId.missing, ["INFO_REQUESTS_OWNER_ID"]);
  assert.equal(parse(noId.root).INFO_REQUESTS_ENABLED, "false");

  const kept = syncEnvs({ ...FULL, INFO_REQUESTS_OWNER_ID: "" }, full.root, full.app);
  assert.equal(parse(kept.root).INFO_REQUESTS_OWNER_ID, FULL.INFO_REQUESTS_OWNER_ID, "un secreto vacío no borra el dato del servidor");
  assert.equal(kept.enabled, true);

  const off = syncEnvs({ ...FULL, INFO_REQUESTS_ENABLED: "" }, full.root, full.app);
  assert.equal(parse(off.root).INFO_REQUESTS_ENABLED, "false", "sin la variable queda apagado");

  const spaced = syncEnvs({ ...FULL, INFO_REQUESTS_OWNER_NAME: "  Persona\r\nX=1  " }, ROOT, "");
  assert.equal(parse(spaced.root).INFO_REQUESTS_OWNER_NAME, "Persona X=1", "un salto de línea no agrega otra variable");
  assert.throws(() => syncEnvs({ ...FULL, INFO_REQUESTS_OWNER_ADDRESS: "a'b\"c`d" }, ROOT, ""), (err: Error) =>
    err.message.includes("INFO_REQUESTS_OWNER_ADDRESS") && !err.message.includes("a'b"), "el error nombra la variable, no el dato");

  console.log("info-requests-env: OK");
}

void main().catch((err) => { console.error(err); process.exit(1); });
