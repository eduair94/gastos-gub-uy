/**
 * El transporte de push arma un pedido cifrado con las claves VAPID del entorno.
 * `web-push` 4 perdió el export por defecto y los tipos no lo avisan: con el import viejo
 * este test falla al construir el transporte.
 *
 * Run: npx tsx tests/unit/webpush-transport.test.ts
 */
import assert from "node:assert/strict";
import { createECDH } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import * as webpush from "web-push";

const vapid = webpush.generateVAPIDKeys();
process.env.VAPID_PUBLIC_KEY = vapid.publicKey;
process.env.VAPID_PRIVATE_KEY = vapid.privateKey;
process.env.VAPID_SUBJECT = "mailto:test@example.com";

async function main(): Promise<void> {
  const { createPusher } = await import("../../src/services/webpush");
  const pusher = createPusher();
  const browser = createECDH("prime256v1");
  browser.generateKeys();
  const keys = { p256dh: browser.getPublicKey("base64url"), auth: Buffer.alloc(16, 1).toString("base64url") };

  const details = webpush.generateRequestDetails({ endpoint: "https://push.example.com/x", keys }, "hola", { TTL: 60 });
  assert.equal(details.method, "POST");
  assert.match(String(details.headers.Authorization), /^vapid t=/);

  // `.invalid` nunca resuelve (RFC 2606): el pedido real sale y el error de red vuelve como resultado.
  // No marca la suscripción como muerta.
  const result = await pusher.send({ endpoint: "https://push.invalid/x", keys }, "hola");
  assert.equal(result.ok, false);
  assert.equal(result.skipped, undefined, "el transporte real corre, no el de relleno");
  assert.equal(result.gone, false);
  assert.match(result.error ?? "", /ENOTFOUND|EAI_AGAIN/);

  // Un servicio interno SÍ escucha: el transporte lo rechaza sin abrir la conexión.
  let connections = 0;
  const internal = createServer().on("connection", () => { connections += 1; }).listen(0, "127.0.0.1");
  await new Promise((done) => internal.once("listening", done));
  const { port } = internal.address() as AddressInfo;
  const byIp = await pusher.send({ endpoint: `https://127.0.0.1:${port}/x`, keys }, "hola");
  assert.equal(byIp.ok, false);
  assert.equal(byIp.gone, false);
  assert.match(byIp.error ?? "", /Rango de IP no permitido/);
  assert.equal(connections, 0, "el pedido no llega al servicio interno");
  await new Promise((done) => internal.close(done));

  console.log("webpush-transport: OK");
}

void main().catch((err) => { console.error(err); process.exit(1); });
