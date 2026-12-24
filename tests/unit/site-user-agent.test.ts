/**
 * Los jobs se identifican con el sitio y no con GitHub. Sin DB ni red. Correr:
 *   npx tsx tests/unit/site-user-agent.test.ts
 *
 * QUÉ PROTEGE. comprasestatales.gub.uy contesta 403 a un user agent que enlaza a GitHub. El catálogo de
 * artículos estuvo sin actualizarse desde el 12-10-2026 hasta el 24-12-2026.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const JOBS = join(__dirname, "..", "..", "src", "jobs");
const blocked = readdirSync(JOBS, { recursive: true, encoding: "utf8" })
  .filter(file => file.endsWith(".ts"))
  .filter((file) => {
    const code = readFileSync(join(JOBS, file), "utf8");
    // YouTube y los diarios aceptan el enlace al repositorio: ahí el bloqueo no existe.
    return /const \w*UA = "[^"]*github\.com/.test(code) && /gub\.uy/.test(code);
  });
assert.deepEqual(blocked, []);
console.log("site-user-agent: OK");
