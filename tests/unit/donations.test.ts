/**
 * Los aportes: montos, estados y los dos proveedores, con un `fetch` de mentira.
 *
 * Run: npx tsx tests/unit/donations.test.ts
 */
import assert from "node:assert/strict";
import { isDonationAmount, isDonationId, isSettleDue, type DonationStatus } from "../../shared/donations/donation";
import {
  createDonationClients, createMercadoPago, createPayPal, mpNotifiedPaymentId, ProviderError, readMpPayment,
  type DonationOrder, type Fetcher, type ProviderPayment,
} from "../../shared/donations/providers";
import { applyPayments, donationEmail, settleDonation, type DonationStore, type StoredDonation } from "../../shared/donations/settle";

const ID = `clt-${"a".repeat(32)}`;
const URLS = { siteUrl: "https://sitio.test", returnUrl: `https://sitio.test/apoyar?aporte=${ID}` };
const MP_ORDER: DonationOrder = { _id: ID, provider: "mercadopago", amount: 500, currency: "UYU" };
const PP_ORDER: DonationOrder = { _id: ID, provider: "paypal", amount: 10, currency: "USD", providerRef: "ORD1" };

interface Call { method: string; url: string; headers: Record<string, string>; body: string }

/** Responde según `METODO ruta`. Una lista da una respuesta por llamada y repite la última. */
function fakeFetch(routes: Record<string, unknown>): { fetcher: Fetcher; calls: Call[] } {
  const calls: Call[] = [];
  const fetcher = (async (input: unknown, init: RequestInit = {}) => {
    const url = String(input);
    const method = init.method ?? "GET";
    calls.push({ method, url, headers: init.headers as Record<string, string>, body: String(init.body ?? "") });
    const key = `${method} ${new URL(url).pathname}`;
    assert.ok(key in routes, `llamada sin respuesta preparada: ${key}`);
    const route = routes[key];
    const answer = (Array.isArray(route) ? (route.length > 1 ? route.shift() : route[0]) : route) as { status?: number; json: unknown };
    return new Response(JSON.stringify(answer.json), { status: answer.status ?? 200 });
  }) as Fetcher;
  return { fetcher, calls };
}

/** Un guardado en memoria con la misma regla que Mongo: cambia sólo desde los estados permitidos. */
function memory(donation: StoredDonation) {
  const notices: string[] = [];
  let paymentId = "";
  const store: DonationStore = {
    async touch() {},
    async move(id, from, to, payment) {
      if (id !== donation._id || !from.includes(donation.status)) return false;
      donation.status = to;
      paymentId = payment;
      return true;
    },
  };
  return { store, notices, paymentId: () => paymentId, onPaid: async (_: DonationOrder, p: ProviderPayment) => { notices.push(p.id); } };
}

const pay = (over: Partial<ProviderPayment> = {}): ProviderPayment =>
  ({ id: "mp:1", donationId: ID, amount: 500, currency: "UYU", status: "paid", ...over });

function rules(): void {
  assert.ok(isDonationAmount("mercadopago", 50) && isDonationAmount("mercadopago", 50_000));
  for (const bad of [49, 50_001, 100.5, -200, Number.NaN, Infinity, "500", null, { $gt: 0 }]) {
    assert.equal(isDonationAmount("mercadopago", bad), false, `monto inválido: ${String(bad)}`);
  }
  assert.ok(isDonationAmount("paypal", 3) && !isDonationAmount("paypal", 2));
  assert.ok(isDonationId(ID));
  for (const bad of [`${ID}0`, "clt-zz", { $ne: null }, undefined]) assert.equal(isDonationId(bad), false);
}

function due(): void {
  const now = new Date("2027-01-10T12:00:00Z");
  const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000);
  const mp = { provider: "mercadopago", status: "open" } as const;
  const pp = { provider: "paypal", status: "open" } as const;
  assert.ok(isSettleDue({ ...mp, createdAt: ago(1) }, now), "nunca se preguntó");
  assert.ok(!isSettleDue({ ...mp, createdAt: ago(20), checkedAt: ago(5) }, now));
  assert.ok(isSettleDue({ ...mp, createdAt: ago(20), checkedAt: ago(11) }, now));
  assert.ok(!isSettleDue({ ...mp, createdAt: ago(5 * 1440), checkedAt: ago(300) }, now), "un aporte viejo espera 6 horas");
  assert.ok(!isSettleDue({ ...mp, createdAt: ago(11 * 1440) }, now), "pasada la ventana no se pregunta más");
  assert.ok(!isSettleDue({ ...pp, createdAt: ago(300) }, now), "PayPal ya anuló la orden sin aprobar");
  assert.ok(isSettleDue({ ...pp, status: "pending", createdAt: ago(300) }, now));
  assert.ok(!isSettleDue({ ...mp, status: "paid", createdAt: ago(1) }, now));
  assert.ok(isSettleDue({ ...mp, status: "rejected", createdAt: ago(1) }, now), "la misma página acepta otra tarjeta");
  assert.ok(!isSettleDue({ ...pp, status: "rejected", createdAt: ago(1) }, now), "una orden rechazada no se cobra otra vez");
}

async function settling(): Promise<void> {
  const donation: StoredDonation = { ...MP_ORDER, status: "open" };
  const db = memory(donation);
  const quiet = console.error;
  console.error = () => {};
  for (const bad of [pay({ amount: 50 }), pay({ currency: "ARS" }), pay({ donationId: `clt-${"b".repeat(32)}` })]) {
    assert.equal(await applyPayments(donation, [bad], db), "open", "un pago que no coincide no se asienta");
  }
  console.error = quiet;
  assert.equal(await applyPayments(donation, [pay({ id: "mp:0", status: "rejected" }), pay()], db), "paid", "cuenta el mejor intento");
  assert.equal(db.paymentId(), "mp:1");

  const stale: StoredDonation = { ...donation, status: "open" };
  assert.equal(await applyPayments(stale, [pay()], db), "paid", "otro proceso lo asentó antes");
  assert.deepEqual(db.notices, ["mp:1"], "un solo correo");
  assert.equal(await applyPayments({ ...donation }, [pay({ status: "pending" })], db), "paid", "una lectura atrasada no deshace el pago");
  assert.equal(await applyPayments({ ...donation }, [pay({ status: "refunded" })], db), "refunded");
  assert.equal(donation.status as DonationStatus, "refunded");

  const cash: StoredDonation = { ...MP_ORDER, status: "pending" };
  assert.equal(
    await applyPayments(cash, [pay({ id: "mp:2", status: "rejected" }), pay({ status: "pending" })], memory(cash)), "pending",
    "un intento rechazado no tapa el cupón pendiente",
  );

  const twice: StoredDonation = { ...MP_ORDER, status: "open" };
  const both = memory(twice);
  const logged: string[] = [];
  console.error = (line: string) => { logged.push(line); };
  await applyPayments(twice, [pay(), pay({ id: "mp:2" })], both);
  console.error = quiet;
  assert.match(logged.join(), /más de una vez: mp:1, mp:2/, "un cobro doble queda en el log");
  assert.deepEqual(both.notices, ["mp:1"]);
  assert.equal(await applyPayments({ ...twice }, [pay({ id: "mp:2", status: "refunded" }), pay()], both), "paid", "devolver el repetido no deshace el aporte");

  const refunded: StoredDonation = { ...MP_ORDER, status: "paid" };
  assert.equal(
    await applyPayments(refunded, [pay({ id: "mp:2", status: "pending" }), pay({ status: "refunded" })], memory(refunded)), "refunded",
    "un cupón sin pagar no tapa la devolución",
  );

  const other: StoredDonation = { ...MP_ORDER, status: "open" };
  const failing = memory(other);
  console.error = () => {};
  const status = await applyPayments(other, [pay()], { store: failing.store, onPaid: async () => { throw new Error("correo caído"); } });
  console.error = quiet;
  assert.equal(status, "paid", "un correo que falla no deshace el aporte");

  assert.equal(await settleDonation({ ...MP_ORDER, status: "open" }, { clients: {}, ...db }), "open", "sin credenciales no cambia nada");
}

async function mercadoPago(): Promise<void> {
  const raw = { id: 77, status: "approved", transaction_amount: 500, currency_id: "UYU", external_reference: ID };
  const { fetcher, calls } = fakeFetch({
    "POST /checkout/preferences": { json: { id: "pref1", init_point: "https://mp.test/pagar" } },
    "GET /v1/payments/search": { json: { results: [{ id: 77, status: "pending" }] } },
    "GET /v1/payments/77": { json: raw },
  });
  const mp = createMercadoPago("clave", fetcher);
  assert.deepEqual(await mp.open(MP_ORDER, URLS), { ref: "pref1", url: "https://mp.test/pagar" });
  const sent = JSON.parse(calls[0]!.body);
  assert.deepEqual([sent.items[0].unit_price, sent.items[0].currency_id, sent.external_reference], [500, "UYU", ID]);
  assert.ok(sent.notification_url.startsWith("https://sitio.test/api/donations/webhook/mercadopago"));
  assert.deepEqual(await mp.payments(MP_ORDER), [pay({ id: "mp:77" })], "el estado sale de releer el pago, no del buscador");
  assert.equal(readMpPayment({ ...raw, status: "desconocido" }), null);
  assert.equal(readMpPayment({ ...raw, external_reference: null }), null, "un pago de otro origen");

  assert.equal(mpNotifiedPaymentId({ "type": "payment", "data.id": "77" }, null), "77");
  assert.equal(mpNotifiedPaymentId({}, { type: "payment", data: { id: 77 } }), "77");
  assert.equal(mpNotifiedPaymentId({ type: "merchant_order", id: "77" }, null), null);
  assert.equal(mpNotifiedPaymentId({ "type": "payment", "data.id": "../users/me" }, null), null, "el id no arma otra ruta");
}

async function payPal(): Promise<void> {
  const token = { json: { access_token: "t", expires_in: 3600 } };
  const credentials = { clientId: "id", clientSecret: "secreto", sandbox: false };
  const captured = {
    status: "COMPLETED",
    purchase_units: [{ reference_id: ID, payments: { captures: [{ id: "CAP1", status: "COMPLETED", custom_id: ID, amount: { value: "10.00", currency_code: "USD" } }] } }],
  };
  const paid = [pay({ id: "pp:CAP1", amount: 10, currency: "USD" })];

  const opening = fakeFetch({
    "POST /v1/oauth2/token": token,
    "POST /v2/checkout/orders": { json: { id: "ORD1", links: [{ rel: "payer-action", href: "https://pp.test/pagar" }] } },
  });
  assert.deepEqual(await createPayPal(credentials, opening.fetcher).open(PP_ORDER, URLS), { ref: "ORD1", url: "https://pp.test/pagar" });
  const sent = JSON.parse(opening.calls[1]!.body);
  assert.deepEqual(sent.purchase_units[0].amount, { currency_code: "USD", value: "10.00" });
  assert.match(sent.payment_source.paypal.experience_context.cancel_url, /aporte=clt-a+&cancelado=1$/);

  const approved = fakeFetch({
    "POST /v1/oauth2/token": token,
    "GET /v2/checkout/orders/ORD1": [{ json: { status: "APPROVED" } }, { json: captured }],
    "POST /v2/checkout/orders/ORD1/capture": { json: { status: "COMPLETED" } },
  });
  assert.deepEqual(await createPayPal(credentials, approved.fetcher).payments(PP_ORDER), paid, "cobra la orden aprobada");
  const capture = approved.calls.find(c => c.url.endsWith("/capture"))!;
  assert.equal(capture.headers["PayPal-Request-Id"], `${ID}-capture`, "repetir el cobro no cobra dos veces");
  assert.equal(approved.calls.filter(c => c.url.endsWith("/token")).length, 1, "una clave sirve para todas las llamadas");

  const twice = fakeFetch({
    "POST /v1/oauth2/token": token,
    "GET /v2/checkout/orders/ORD1": [{ json: { status: "APPROVED" } }, { json: captured }],
    "POST /v2/checkout/orders/ORD1/capture": { status: 422, json: { details: [{ issue: "ORDER_ALREADY_CAPTURED" }] } },
  });
  assert.deepEqual(await createPayPal(credentials, twice.fetcher).payments(PP_ORDER), paid, "otro proceso cobró primero");

  const declined = fakeFetch({
    "POST /v1/oauth2/token": token,
    "GET /v2/checkout/orders/ORD1": { json: { status: "APPROVED" } },
    "POST /v2/checkout/orders/ORD1/capture": { status: 422, json: { details: [{ issue: "INSTRUMENT_DECLINED" }] } },
  });
  assert.equal((await createPayPal(credentials, declined.fetcher).payments(PP_ORDER))[0]!.status, "rejected");

  const gone = fakeFetch({ "POST /v1/oauth2/token": token, "GET /v2/checkout/orders/ORD1": { status: 404, json: { name: "RESOURCE_NOT_FOUND" } } });
  assert.deepEqual(await createPayPal(credentials, gone.fetcher).payments(PP_ORDER), []);

  const down = fakeFetch({ "POST /v1/oauth2/token": token, "GET /v2/checkout/orders/ORD1": { status: 503, json: {} } });
  await assert.rejects(createPayPal(credentials, down.fetcher).payments(PP_ORDER), (error: unknown) =>
    error instanceof ProviderError && error.status === 503 && !error.message.includes("secreto"));
}

function configuration(): void {
  assert.deepEqual(Object.keys(createDonationClients({})), []);
  assert.deepEqual(Object.keys(createDonationClients({ MERCADOPAGO_ACCESS_TOKEN: "x", PAYPAL_CLIENT_ID: "y" })), ["mercadopago"], "PayPal necesita las dos");
  const mail = donationEmail(MP_ORDER, pay({ id: "mp:77" }), "https://sitio.test");
  assert.match(mail.subject, /\$ 500 por Mercado Pago/);
  assert.match(mail.text, /Número de pago: 77/);
}

async function main(): Promise<void> {
  rules();
  due();
  configuration();
  await settling();
  await mercadoPago();
  await payPal();
  console.log("donations: OK");
}

void main().catch((err) => { console.error(err); process.exit(1); });
