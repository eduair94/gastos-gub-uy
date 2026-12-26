/**
 * El deploy pasa la clave del rastreador del secreto de GitHub al `.env`.
 *
 * Run: npx tsx tests/unit/crawler-env.test.ts
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parse } from "dotenv";

const ROOT = "MONGODB_URI='mongodb://x'\nCRAWL4AI_BASE_URL=https://c4.test\n# fin";

async function main(): Promise<void> {
  const { syncCrawlerEnv } = await import(pathToFileURL(join(process.cwd(), "scripts/sync-crawler-env.mjs")).href);
  const first = syncCrawlerEnv({ CRAWL4AI_API_TOKEN: " clave-1\n" }, ROOT);
  assert.ok(first.startsWith(`${ROOT}\n`), "lo que ya estaba no cambia");
  assert.equal(parse(first).CRAWL4AI_API_TOKEN, "clave-1");
  assert.equal(parse(first).CRAWL4AI_BASE_URL, "https://c4.test");
  assert.equal(syncCrawlerEnv({ CRAWL4AI_API_TOKEN: "clave-1" }, first), first, "otro deploy no duplica la línea");
  assert.equal(parse(syncCrawlerEnv({ CRAWL4AI_API_TOKEN: "clave-2" }, first)).CRAWL4AI_API_TOKEN, "clave-2");
  assert.equal(syncCrawlerEnv({ CRAWL4AI_API_TOKEN: "" }, first), first, "sin secreto no borra la clave");
  assert.throws(() => syncCrawlerEnv({ CRAWL4AI_API_TOKEN: "clave X=1" }, ROOT), (err: Error) => !err.message.includes("clave X"));
  const both = parse(syncCrawlerEnv({ CRAWL4AI_API_TOKEN: "clave-1", GOOGLE_SEARCH_URL: "https://g.test" }, first));
  assert.deepEqual([both.CRAWL4AI_API_TOKEN, both.GOOGLE_SEARCH_URL], ["clave-1", "https://g.test"]);
  const onlyKey = syncCrawlerEnv({ CRAWL4AI_API_TOKEN: "clave-2" }, "GOOGLE_SEARCH_URL='https://g.test'\n");
  assert.equal(parse(onlyKey).GOOGLE_SEARCH_URL, "https://g.test", "el secreto que falta no borra el otro dato");
  console.log("crawler-env: OK");
}

void main().catch((err) => { console.error(err); process.exit(1); });
