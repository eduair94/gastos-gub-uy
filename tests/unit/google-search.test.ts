/**
 * El buscador de Google distingue «no hay resultados» de «no hubo búsqueda».
 *
 * Run: npx tsx tests/unit/google-search.test.ts
 */
import assert from "node:assert/strict";
import { createGoogleSearch } from "../../src/jobs/enrich/google-search";

const answer = (status: number, body: unknown, seen: string[] = []) =>
  createGoogleSearch("https://g.test", async (url) => { seen.push(url); return { status, json: async () => body }; });

async function main(): Promise<void> {
  const seen: string[] = [];
  const hits = await answer(200, { results: [{ url: "https://a.uy", title: "A", description: "d" }, { title: "sin url" }] }, seen)("GÜELVI & CIA");
  assert.deepEqual(hits, [{ url: "https://a.uy", title: "A", snippet: "d" }]);
  assert.equal(new URL(seen[0]!).searchParams.get("query"), "GÜELVI & CIA");
  assert.equal(new URL(seen[0]!).searchParams.get("gl"), "uy");

  assert.deepEqual(await answer(404, { error: "NO_RESULTS", results: [] })("x"), []);
  assert.equal(await answer(404, { error: "Not found" })("x"), null, "otra ruta no es «sin resultados»");
  assert.equal(await answer(503, { success: false })("x"), null);
  assert.equal(await answer(200, { success: false, error: "x", results: [] })("x"), null);
  assert.equal(await createGoogleSearch("https://g.test", async () => { throw new Error("red"); })("x"), null);
  console.log("google-search: OK");
}

void main().catch((err) => { console.error(err); process.exit(1); });
