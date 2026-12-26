/**
 * Un modelo sin cuota vuelve a probarse a la hora, y no antes. Un job que nunca termina lo necesita.
 *
 * Run: npx tsx tests/unit/structured-bench.test.ts
 */
import assert from "node:assert/strict";
import { callStructured, resetStructuredState } from "../../shared/ai/structured";

async function main(): Promise<void> {
  const realFetch = globalThis.fetch;
  const realNow = Date.now;
  const savedKey = process.env.CLAUDE_AGENT_API_KEY;
  delete process.env.CLAUDE_AGENT_API_KEY;
  resetStructuredState();
  let requests = 0;
  let quota = false;
  globalThis.fetch = (async () => {
    requests++;
    return quota
      ? new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"ok":true}' }] } }] }), { status: 200 })
      : new Response(JSON.stringify({ error: { code: 429, details: [{ retryDelay: "3600s" }] } }), { status: 429 });
  }) as typeof fetch;
  const ask = () => callStructured<{ ok: boolean }>({
    apiKey: "clave-prueba", model: "gemini-2.5-flash-lite", systemInstruction: "s", prompt: "p", maxRetries: 0,
    schema: { type: "OBJECT", properties: { ok: { type: "BOOLEAN" } }, required: ["ok"] },
  });
  try {
    await assert.rejects(ask());
    const spent = requests;
    quota = true;
    await assert.rejects(ask());
    assert.equal(requests, spent, "dentro de la hora no gasta otra llamada");
    const later = realNow() + 3_601_000;
    Date.now = () => later;
    assert.equal((await ask()).data.ok, true, "a la hora vuelve a preguntar");
  } finally {
    globalThis.fetch = realFetch;
    Date.now = realNow;
    if (savedKey !== undefined) process.env.CLAUDE_AGENT_API_KEY = savedKey;
    resetStructuredState();
  }
  console.log("structured-bench: OK");
}

void main().catch((err) => { console.error(err); process.exit(1); });
