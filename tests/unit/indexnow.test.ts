/**
 * El aviso de páginas nuevas a Bing.
 *
 *   npx tsx tests/unit/indexnow.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { INDEXNOW_KEY, indexNowBody, MAX_URLS, submitIndexNow } from "../../src/jobs/lib/indexnow";

const ROOT = join(__dirname, "../..");

// El buscador compara la clave con este archivo. Si no coinciden, rechaza todo con un 403.
assert.match(INDEXNOW_KEY, /^[a-f0-9]{32}$/);
assert.equal(readFileSync(join(ROOT, `app/public/${INDEXNOW_KEY}.txt`), "utf8"), INDEXNOW_KEY);

const body = indexNowBody(["/llamados/1", "/suppliers/R/1", "/llamados/1"]);
assert.deepEqual(body.urlList, ["https://conlatuya.checkleaked.cc/llamados/1", "https://conlatuya.checkleaked.cc/suppliers/R/1"]);
assert.equal(body.keyLocation, `https://conlatuya.checkleaked.cc/${INDEXNOW_KEY}.txt`);
const many = Array.from({ length: MAX_URLS + 5 }, (_, i) => `/contracts/${i}`);
assert.equal(indexNowBody(many).urlList.length, MAX_URLS);
assert.ok(indexNowBody(many).urlList[0]!.endsWith("/contracts/0"), "sobra lo del final");

async function main(): Promise<void> {
  const answers = (...statuses: Array<number | Error>) => {
    const calls: RequestInit[] = [];
    const waits: number[] = [];
    const post = async (_url: string, init: RequestInit) => {
      const next = statuses[calls.push(init) - 1]!;
      if (next instanceof Error) throw next;
      return { status: next, ok: next < 300 };
    };
    return { calls, waits, options: { post, wait: async (ms: number) => void waits.push(ms) } };
  };

  const fine = answers(202);
  assert.equal(await submitIndexNow(["/a", "/b"], fine.options), 2);
  assert.equal(JSON.parse(String(fine.calls[0]!.body)).urlList.length, 2);

  const passing = answers(503, new Error("read ECONNRESET"), 200);
  assert.equal(await submitIndexNow(["/a"], passing.options), 1);
  assert.deepEqual(passing.waits, [30_000, 60_000]);

  const down = answers(429, 429, 429);
  await assert.rejects(submitIndexNow(["/a"], down.options), /429 en el intento 3/);
  const refused = answers(403);
  await assert.rejects(submitIndexNow(["/a"], refused.options), /403 en el intento 1/);

  const none = answers();
  assert.equal(await submitIndexNow([], none.options), 0);
  assert.equal(none.calls.length, 0, "sin páginas no avisa");

  console.log("indexnow.test OK");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
