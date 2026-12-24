/**
 * Lector de comprasestatales.gub.uy (src/jobs/lib/comprasestatales-reader.ts).
 * Corré: npx tsx tests/unit/test-comprasestatales-reader.ts
 */
import assert from "node:assert/strict";
import { createSiteReader, MAX_REFUSALS_IN_A_ROW, SITE_USER_AGENT } from "../../src/jobs/lib/comprasestatales-reader";

function reader(statuses: Array<number | "corte">) {
  const agents: string[] = [];
  const read = createSiteReader({
    timeoutMs: 1000,
    fetchImpl: (async (_url: string, init: RequestInit) => {
      agents.push((init.headers as Record<string, string>)["User-Agent"]!);
      const next = statuses.shift();
      if (next === "corte") throw new Error("ECONNRESET");
      return new Response("Genérico", { status: next! });
    }) as unknown as typeof fetch,
  });
  return { read, agents };
}

async function main() {
  assert.ok(!/github/i.test(SITE_USER_AGENT), "el sitio rechaza un user agent que enlaza a GitHub");
  assert.match(SITE_USER_AGENT, /^gastos-gub\//);

  const ok = reader([200, 404]);
  assert.equal((await ok.read("u")).body?.toString("utf8"), "Genérico");
  assert.deepEqual(await ok.read("u"), { body: null, notFound: true });
  assert.deepEqual(ok.agents, [SITE_USER_AGENT, SITE_USER_AGENT]);

  const refused = reader(Array(MAX_REFUSALS_IN_A_ROW).fill(403));
  for (let i = 1; i < MAX_REFUSALS_IN_A_ROW; i++) assert.deepEqual(await refused.read("u"), { body: null, notFound: false });
  await assert.rejects(refused.read("u"), /rechazó 10 pedidos seguidos \(HTTP 403\)/);

  // Un 404 dice que el sitio contesta: la cuenta vuelve a cero.
  const mixed = reader([...Array(9).fill(429), 404, ...Array(9).fill(429)]);
  for (let i = 0; i < 19; i++) assert.equal((await mixed.read("u")).body, null);

  // Un corte no prueba que el archivo falte.
  assert.deepEqual(await reader(["corte"]).read("u"), { body: null, notFound: false });
  console.log("✓ lector de comprasestatales: todo en verde");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
