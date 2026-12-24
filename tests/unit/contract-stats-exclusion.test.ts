/**
 * Un monto imposible no entra en ninguna suma. Sin DB ni red. Correr:
 *   npx tsx tests/unit/contract-stats-exclusion.test.ts
 *
 * QUÉ PROTEGE. La ficha de un contrato con monto imposible dice "Los totales del sitio no suman este
 * registro". El explorador lo sumaba: el 24-12-2026 el total de 2024 era $ 609.315 M y un solo
 * registro ponía más de la mitad. Otras tres copias usaban un umbral del doble.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const SERVER = join(__dirname, "..", "..", "app", "server");
let failed = 0;
function ok(name: string, cond: boolean, detail = ""): void {
  console.log(`  ${cond ? "✓" : "✗"} ${name}${cond || !detail ? "" : ` — ${detail}`}`);
  if (!cond) failed++;
}

const stats = readFileSync(join(SERVER, "api", "contracts", "stats.get.ts"), "utf8");
ok("ninguna suma del resumen toma el monto crudo", !/\$(sum|avg): '\$amount\.primaryAmount'/.test(stats));
ok("la respuesta informa lo que dejó afuera", /excluded: \{ count: .*, value: /.test(stats));

// El 24-12-2026 el histograma sumaba 2.240.299 compras al lado de «1.448.499 contratos».
const degraded = stats.slice(stats.indexOf("async function degradedStats"), stats.indexOf("function commonWordStats"));
ok("el histograma de un filtro amplio cuenta ese filtro", /\$match: match[\s\S]*'\$sourceYear'/.test(degraded) && !degraded.includes("FilterDataModel"));

// Un filtro que filtra y no está en la clave mezcla dos vistas en la caché. Pasó con `hasReiteracion` y `ocids`.
const listed = (name: string) => [...(stats.match(new RegExp(`const ${name} = \\[([\\s\\S]*?)\\] as const`))?.[1] ?? "").matchAll(/'(\w+)'/g)].map(m => m[1]);
const known = new Set([...listed("SELECTIVE_PARAMS"), ...listed("TENDER_PARAMS"), ...listed("BROAD_PARAMS")]);
const list = readFileSync(join(SERVER, "api", "contracts", "index.get.ts"), "utf8");
const builder = list.slice(list.indexOf("export function buildContractFilters"), list.indexOf("const WALK_MAX_TIME_MS"));
const used = [...new Set([...builder.matchAll(/query\.(\w+)/g)].map(m => m[1]))];
const missing = used.filter(p => !known.has(p));
ok("todo filtro acota o está en la clave de la caché", used.length > 15 && missing.length === 0, missing.join(", "));

const walk = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);
  return statSync(path).isDirectory() ? walk(path) : /\.ts$/.test(name) ? [path] : [];
});
const copies = walk(SERVER).filter(f => /const \w+ = (1e11|5e10|50e9|100_000_000_000|50_000_000_000)\b/.test(readFileSync(f, "utf8")));
ok("el umbral vive sólo en shared/utils/plausible-amount.ts", copies.length === 0, copies.join(", "));

if (failed) process.exit(1);
