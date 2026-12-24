/**
 * El rango de Node del build es el mismo en el script, en app/package.json y en Nuxt.
 *
 * Run: npx tsx tests/unit/node-support.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

async function main(): Promise<void> {
  const url = pathToFileURL(join(process.cwd(), "scripts/node-support.mjs")).href;
  const { supportsNuxt, isDeployBuildNode } = await import(url);

  for (const ok of ["22.22.3", "v22.24.0", "24.15.0", "26.0.0", "27.1.0"]) assert.equal(supportsNuxt(ok), true, ok);
  for (const no of ["18.20.0", "20.17.0", "22.14.0", "22.22.2", "23.1.0", "24.14.9", "25.9.0"]) assert.equal(supportsNuxt(no), false, no);
  assert.equal(isDeployBuildNode("26.15.0"), false, "el deploy compila en LTS probada");
  assert.equal(isDeployBuildNode("22.24.0"), true);

  const range = "^22.22.3 || ^24.15.0 || >=26.0.0";
  assert.equal(JSON.parse(readFileSync("app/package.json", "utf8")).engines.node, range);
  const lock = JSON.parse(readFileSync("app/package-lock.json", "utf8"));
  assert.equal(lock.packages["node_modules/nuxt"].engines.node, range, "Nuxt cambió su rango: actualizá node-support.mjs");

  console.log("node-support: OK");
}

void main().catch((err) => { console.error(err); process.exit(1); });
