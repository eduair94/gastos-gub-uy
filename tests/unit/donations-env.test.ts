/**
 * El deploy pasa las credenciales de los aportes de los secretos de GitHub al `.env`.
 *
 * Run: npx tsx tests/unit/donations-env.test.ts
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parse } from "dotenv";

const ROOT = "MONGODB_URI='mongodb://x'\n# fin";

async function main(): Promise<void> {
  const { syncDonationsEnv } = await import(pathToFileURL(join(process.cwd(), "scripts/sync-donations-env.mjs")).href);
  const all = { MERCADOPAGO_ACCESS_TOKEN: " mp-1\n", PAYPAL_CLIENT_ID: "pp-id", PAYPAL_CLIENT_SECRET: "pp-secret" };
  const first = syncDonationsEnv(all, ROOT);
  assert.ok(first.startsWith(`${ROOT}\n`), "lo que ya estaba no cambia");
  assert.equal(parse(first).MERCADOPAGO_ACCESS_TOKEN, "mp-1");
  assert.equal(parse(first).PAYPAL_CLIENT_SECRET, "pp-secret");
  assert.equal(syncDonationsEnv(all, first), first, "otro deploy no duplica las líneas");
  const withoutPaypal = parse(syncDonationsEnv({ MERCADOPAGO_ACCESS_TOKEN: "mp-1", PAYPAL_CLIENT_ID: "" }, first));
  assert.deepEqual([withoutPaypal.MERCADOPAGO_ACCESS_TOKEN, withoutPaypal.PAYPAL_CLIENT_ID], ["mp-1", undefined], "borrar el secreto apaga el medio");
  assert.equal(syncDonationsEnv({}, ROOT), ROOT, "sin secretos el archivo no cambia");
  assert.throws(() => syncDonationsEnv({ PAYPAL_CLIENT_ID: "clave X=1" }, ROOT), (err: Error) => !err.message.includes("clave X"));
  console.log("donations-env: OK");
}

void main().catch((err) => { console.error(err); process.exit(1); });
