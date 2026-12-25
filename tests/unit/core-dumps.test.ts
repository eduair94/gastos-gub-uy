/**
 * Los procesos de PM2 no dejan volcados de memoria. Sin DB ni red. Correr:
 *   npx tsx tests/unit/core-dumps.test.ts
 *
 * QUÉ PROTEGE. PM2 corre con `LimitCORE=infinity`. El 24-12-2026 una tarea del cron se quedó sin
 * heap y su volcado de 2,9 GB llenó el disco del server 167.
 *
 * La primera parte mira el límite real del proceso, así que sólo corre en Linux.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { disableCoreDumps } from "../../shared/utils/core-dumps";

const ROOT = join(__dirname, "..", "..");

let passed = 0;
let failed = 0;
function ok(name: string, cond: boolean, detail = ""): void {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.error(`  ✗ ${name}${detail ? ` — ${detail}` : ""}`); }
}

const coreLimit = (limits: string): string =>
  /^Max core file size\s+(\S+)\s+(\S+)/m.exec(limits)?.slice(1, 3).join(":") ?? "missing";

console.log("🧪 volcados de memoria");

if (process.platform === "linux") {
  ok("informa que puso el límite", disableCoreDumps());
  const own = coreLimit(readFileSync("/proc/self/limits", "utf8"));
  ok("el proceso queda en cero", own === "0:0", own);
  const child = coreLimit(execFileSync("cat", ["/proc/self/limits"], { encoding: "utf8" }));
  ok("un proceso hijo lo hereda", child === "0:0", child);
} else {
  ok("fuera de Linux no hace nada", disableCoreDumps() === false);
}

// Los puntos de entrada que PM2 arranca en producción.
const ENTRY_POINTS = [
  "app/server/plugins/core-dumps.ts",
  "src/cronserver.ts",
  "src/jobs/enrich-supplier-contacts.ts",
  "src/uploaders/release-uploader-new.ts",
];
for (const file of ENTRY_POINTS) {
  ok(`${file} lo llama`, /^\s*disableCoreDumps\(\);?\s*$/m.test(readFileSync(join(ROOT, file), "utf8")));
}

console.log(`\n${passed} ok, ${failed} fallas`);
if (failed) process.exit(1);
