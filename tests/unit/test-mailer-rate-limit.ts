/** Resend acepta 10 correos por segundo por equipo. Una tanda mayor espera y reintenta: no pierde correos. */
import assert from "node:assert";
import { ResendMailer } from "../../src/services/mailer";

const message = { to: "a@b.uy", subject: "s", html: "h", text: "t" };

function setup(answers: any[]) {
  const waits: number[] = [];
  let calls = 0;
  const client = { emails: { send: async () => answers[Math.min(calls++, answers.length - 1)] } };
  const mailer = new ResendMailer(client as any, "f@g.uy", undefined, async (ms) => { waits.push(ms); });
  return { mailer, waits, calls: () => calls };
}
const limited = (headers: Record<string, string> | null) =>
  ({ data: null, error: { name: "rate_limit_exceeded", message: "Too many requests", statusCode: 429 }, headers });
const sent = { data: { id: "x1" }, error: null, headers: null };

(async () => {
  const retry = setup([limited({ "retry-after": "2" }), limited(null), sent]);
  assert.deepEqual(await retry.mailer.send(message), { ok: true, id: "x1" });
  assert.deepEqual(retry.waits, [2_000, 1_000], "espera lo que pide Resend, o un segundo");

  const long = setup([limited({ "retry-after": "3600" }), sent]);
  await long.mailer.send(message);
  assert.deepEqual(long.waits, [5_000], "una espera absurda no cuelga el job");

  const never = setup([limited(null)]);
  assert.deepEqual(await never.mailer.send(message), { ok: false, error: "Too many requests" });
  assert.equal(never.calls(), 4, "el reintento tiene tope");

  // La cuota diaria también es un 429, y esperar segundos no la repone.
  const quota = setup([{ data: null, error: { name: "daily_quota_exceeded", message: "quota", statusCode: 429 }, headers: null }]);
  assert.equal((await quota.mailer.send(message)).ok, false);
  assert.equal(quota.calls(), 1);
  assert.deepEqual(quota.waits, []);

  console.log("ok: límite de envío de Resend");
})();
