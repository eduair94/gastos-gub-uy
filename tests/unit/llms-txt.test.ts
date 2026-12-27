/** Cada dirección de `/llms.txt` tiene su página. Un asistente que sigue un enlace muerto no nos cita. */
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const pages: string[] = [];
const walk = (dir: string, route: string) => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, `${route}/${name}`);
    else if (name.endsWith(".vue")) pages.push(`${route}/${name.slice(0, -4)}`.replace(/\/index$/, "") || "/");
  }
};
walk("app/pages", "");
const patterns = pages.map((p) => new RegExp(`^${p.replace(/\[\.\.\.\w+\]/g, ".+").replace(/\[\w+\]/g, "[^/]+")}$`));

const source = readFileSync("app/server/routes/llms.txt.get.ts", "utf8");
const paths = [...source.matchAll(/\$\{site\}(\/[\w./-]+)/g)].map((m) => m[1]!.replace(/\.$/, ""));
assert.ok(paths.length > 35, `sólo ${paths.length} enlaces`);
for (const path of paths) {
  const isRoute = existsSync(`app/server/routes${path}.get.ts`) || existsSync(`app/server${path}.ts`);
  assert.ok(isRoute || patterns.some((p) => p.test(path)), `${path} no tiene página`);
}
for (const section of ["/gastos", "/parlamento", "/llamados", "/suppliers", "/contracts"]) assert.ok(paths.includes(section), `falta ${section}`);

console.log(`llms-txt: OK (${paths.length} enlaces)`);
