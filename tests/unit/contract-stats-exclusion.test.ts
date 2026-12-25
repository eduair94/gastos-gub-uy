/**
 * Un monto imposible no entra en ninguna suma. Sin DB ni red. Correr:
 *   npx tsx tests/unit/contract-stats-exclusion.test.ts
 *
 * QUÉ PROTEGE. La ficha de un contrato con monto imposible dice "Los totales del sitio no suman este
 * registro". El explorador lo sumaba: el 24-12-2026 el total de 2024 era $ 609.315 M y un solo
 * registro ponía más de la mitad. Otras tres copias usaban un umbral del doble.
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { IS_AMENDMENT } from "../../shared/utils/award-amounts";
import { IS_IMPOSSIBLE, SPENT_AMOUNT } from "../../app/server/utils/spent-amount";

const SERVER = join(__dirname, "..", "..", "app", "server");
let failed = 0;
function ok(name: string, cond: boolean, detail = ""): void {
  console.log(`  ${cond ? "✓" : "✗"} ${name}${cond || !detail ? "" : ` — ${detail}`}`);
  if (!cond) failed++;
}

const stats = readFileSync(join(SERVER, "api", "contracts", "stats.get.ts"), "utf8");
ok("ninguna suma del resumen toma el monto crudo", !/\$(sum|avg): '\$amount\.primaryAmount'/.test(stats));
ok("la respuesta informa lo que dejó afuera", /excluded: \{ count: .*, value: /.test(stats));

// Una concesión de $ 956 M que Montevideo cobra bajaba su «gasto» de 2025.
assert.deepEqual(SPENT_AMOUNT, { $cond: [{ $or: [IS_IMPOSSIBLE, { $lte: ["$amount.primaryAmount", 0] }, IS_AMENDMENT] }, null, "$amount.primaryAmount"] });
ok("la respuesta cuenta los ajustes que no sumó", /amendments: \{ count: /.test(stats));
ok("la mediana usa la regla del gasto", /amount: SPENT_AMOUNT \}/.test(stats) && /stage !== 'awardUpdate'/.test(stats));
ok("la respuesta informa lo que el organismo cobra", /income: \{ count: .*, value: Math\.abs/.test(stats));

// El 24-12-2026 el histograma sumaba 2.240.299 compras al lado de «1.448.499 contratos».
const degraded = stats.slice(stats.indexOf("async function degradedStats"), stats.indexOf("function commonWordStats"));
ok("el histograma de un filtro amplio cuenta ese filtro", /\$match: match[\s\S]*'\$sourceYear'/.test(degraded) && !degraded.includes("FilterDataModel"));

// Un filtro que filtra y no está en la clave mezcla dos vistas en la caché. Pasó con `hasReiteracion`,
// `ocids` y `hasAmount=true,`. La clave sale del filtro armado, no de los parámetros.
ok("la clave de la caché es el filtro que corre", /const key = cacheKey\(filters\)/.test(stats) && stats.includes('{ regex: String(value) }') && /filteredStats\(key, /.test(stats) && /broadStats\(key, /.test(stats) && /JSON\.stringify\(filters\.and/.test(stats));

// La caché de las rutas guardaba 5 minutos, y hasta un día como respaldo, un resumen sin mediana.
const config = readFileSync(join(SERVER, "..", "nuxt.config.ts"), "utf8");
ok("un resumen cortado por tiempo sale como incompleto", /summarizeOrDegrade[\s\S]{0,600}complete: false/.test(stats));
ok("el resumen no pasa por la caché de las rutas", !config.includes("'/api/contracts/stats':"));

const walk = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);
  return statSync(path).isDirectory() ? walk(path) : /\.ts$/.test(name) ? [path] : [];
});
const copies = walk(SERVER).filter(f => /const \w+ = (1e11|5e10|50e9|100_000_000_000|50_000_000_000)\b/.test(readFileSync(f, "utf8")));
ok("el umbral vive sólo en shared/utils/plausible-amount.ts", copies.length === 0, copies.join(", "));

const ownRule = walk(SERVER).filter(f => /\$ifNull: \['\$amount\.primaryAmount', 0\]/.test(readFileSync(f, "utf8")));
ok("la regla de qué es gasto vive sólo en spent-amount.ts", ownRule.length === 0, ownRule.join(", "));

// «agua» desde 2024 no llegaba a sumarse, y la página pedía «Agregá un filtro (año…)» con el año puesto.
const explorer = readFileSync(join(SERVER, "..", "pages", "contracts", "index.vue"), "utf8");
ok("con un filtro puesto, el explorador no pide un filtro", /narrowed\.value \? 'contracts\.tooManyToTotal' : 'contracts\.needFilter'/.test(explorer));
// Un total de 0 y un pedido que falló no son «demasiadas compras».
ok("sin respuesta de la API, el explorador no explica nada", /total === undefined \|\| count\.value === 0\) return null/.test(explorer));
ok("un total de 0 dice que falta el monto", /total === 0\) return [^\n]*amendments\?\.count \? [^\n]*contracts\.noAmountOnRecord/.test(explorer));

if (failed) process.exit(1);
