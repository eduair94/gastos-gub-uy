/**
 * Unit tests for the pure watch↔call matcher (shared/matching/match). No DB. Run:
 *   npx tsx tests/unit/test-matcher.ts
 */
import { awardMatchesFilters, watchMatchesCall } from "../../shared/matching/match";
import { splitKeywords } from "../../shared/utils/text";
import type { OpenCallMatchView, WatchInput } from "../../shared/matching/match";
import { normalizeText } from "../../shared/utils/text";

let passed = 0;
let failed = 0;
function ok(name: string, cond: boolean): void {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.error(`  ✗ ${name}`); }
}

function watch(p: Partial<WatchInput>): WatchInput {
  return { categories: [], keywords: [], keywordMode: "any", buyers: [], ...p };
}
function call(p: Partial<OpenCallMatchView>): OpenCallMatchView {
  return { classificationSet: [], searchText: "", ...p };
}

console.log("🧪 matcher");
console.log("==========");

// Category trigger
ok("category intersection matches", watchMatchesCall(
  watch({ categories: ["4472"] }),
  call({ classificationSet: ["4472", "1010"] }),
) !== null);
ok("category disjoint does not match", watchMatchesCall(
  watch({ categories: ["9999"] }),
  call({ classificationSet: ["4472"] }),
) === null);

// Keyword any/all
const text = normalizeText("Reparación de aire acondicionado split");
ok("keyword any hits one", watchMatchesCall(
  watch({ keywords: ["aire", "toner"], keywordMode: "any" }),
  call({ searchText: text }),
) !== null);
ok("keyword all requires every term", watchMatchesCall(
  watch({ keywords: ["aire", "toner"], keywordMode: "all" }),
  call({ searchText: text }),
) === null);
ok("keyword all passes when all present", watchMatchesCall(
  watch({ keywords: ["aire", "split"], keywordMode: "all" }),
  call({ searchText: text }),
) !== null);
ok("keyword is accent/case insensitive", watchMatchesCall(
  watch({ keywords: [normalizeText("Reparación")] }),
  call({ searchText: text }),
) !== null);

// Buyer refinement
ok("buyer refinement blocks non-matching buyer", watchMatchesCall(
  watch({ categories: ["4472"], buyers: ["B1"] }),
  call({ classificationSet: ["4472"], buyerId: "B2" }),
) === null);
ok("buyer refinement allows matching buyer", watchMatchesCall(
  watch({ categories: ["4472"], buyers: ["B1"] }),
  call({ classificationSet: ["4472"], buyerId: "B1" }),
) !== null);

// Value range only excludes when a value exists
ok("value range excludes out-of-range priced call", watchMatchesCall(
  watch({ categories: ["4472"], maxValue: 1000 }),
  call({ classificationSet: ["4472"], estimatedValue: 5000 }),
) === null);
ok("value range does NOT exclude call without a value", watchMatchesCall(
  watch({ categories: ["4472"], maxValue: 1000 }),
  call({ classificationSet: ["4472"] }),
) !== null);

// --- Una lista pegada en un solo campo, y el plural ---
// El 24-12-2026 dos alertas reales guardaban «aditivo, aditivos, combustible…» como una frase: cero avisos en tres meses.
const pasted = watch({ keywords: ["aditivo, aditivos, combustible; gasoil"] });
ok("pasted comma list matches any of its words", watchMatchesCall(pasted, call({ searchText: "compra de combustible para flota" }))?.keywords.join() === "combustible");
ok("pasted list does not match an unrelated call", watchMatchesCall(pasted, call({ searchText: "compra de sillas" })) === null);
const hit = (keyword: string, searchText: string) => watchMatchesCall(watch({ keywords: [keyword] }), call({ searchText })) !== null;
ok("singular finds plural", hit("guante", "guantes de nitrilo") && hit("pintor", "servicio de pintores"));
ok("plural finds singular", hit("camiones", "alquiler de camion") && hit("tanques", "tanque de agua"));
ok("phrase words also vary in number", hit("bolsa de residuo", "bolsas de residuos"));
ok("phrase still matches inside a longer word", hit("aire acondicionado", "aire acondicionados"));
ok("short tokens stay exact", !hit("tv", "tvs") && !hit("gas", "gases"));
ok("a word does not match inside another", !hit("obra", "sobrante") && !hit("piano", "pianola"));
ok("decimal comma does not split", splitKeywords(["cable 2,5 mm, ficha"]).join("|") === "cable 2,5 mm|ficha");

// Buyer-only watch triggers on the refinement
ok("buyer-only watch matches any call from that buyer", watchMatchesCall(
  watch({ buyers: ["B1"] }),
  call({ buyerId: "B1" }),
) !== null);

// Empty watch matches nothing
ok("empty watch matches nothing", watchMatchesCall(
  watch({}),
  call({ classificationSet: ["4472"], searchText: text }),
) === null);

// Reason payload records what matched
const reason = watchMatchesCall(
  watch({ categories: ["4472"], keywords: ["aire"] }),
  call({ classificationSet: ["4472"], searchText: text }),
);
ok("reason lists matched category + keyword", !!reason && reason.categories.includes("4472") && reason.keywords.includes("aire"));

// --- Rubro-node subscriptions (SICE catalog token namespace) ---
// After catalog enrichment a call's classificationSet carries the article code
// PLUS its ancestor tokens, so a watch on a rubro node matches by plain
// intersection with no matcher change.
const enrichedCall = call({ classificationSet: ["28267", "F2", "SF2.6", "C2.6.5", "SC2.6.5.3"] });
ok("rubro clase-node subscription matches an article under it", watchMatchesCall(
  watch({ categories: ["C2.6.5"] }), enrichedCall,
) !== null);
ok("rubro subclase-node subscription matches", watchMatchesCall(
  watch({ categories: ["SC2.6.5.3"] }), enrichedCall,
) !== null);
ok("rubro familia-node subscription matches", watchMatchesCall(
  watch({ categories: ["F2"] }), enrichedCall,
) !== null);
ok("disjoint rubro node does not match", watchMatchesCall(
  watch({ categories: ["C9.9.9"] }), enrichedCall,
) === null);
ok("leaf article code still matches after enrichment (regression)", watchMatchesCall(
  watch({ categories: ["28267"] }), enrichedCall,
) !== null);
ok("mixed leaf+rubro watch matches on the rubro", watchMatchesCall(
  watch({ categories: ["9999", "SF2.6"] }), enrichedCall,
) !== null);

// --- award.created: el RUT coincide en cualquier grafía ---
// El 24-12-2026 un aviso con `R/210002980010` ignoraba las compras de 2026, que llegan como `R210002980010`.
const award = { supplierIds: ["R210002980010"], buyerId: "3-33", amount: 1000 };
for (const supplierId of ["R/210002980010", "R210002980010", "210002980010"]) {
  ok(`award matches supplier written ${supplierId}`, awardMatchesFilters({ supplierId }, award));
}
ok("award of another supplier does not match", !awardMatchesFilters({ supplierId: "210002980011" }, award));
ok("award of another buyer does not match", !awardMatchesFilters({ buyers: ["3-34"] }, award));
ok("award under the minimum does not match", !awardMatchesFilters({ minAmount: 1001 }, award));
ok("award without amount does not pass a minimum", !awardMatchesFilters({ minAmount: 1 }, { supplierIds: [] }));
ok("award with no filters matches", awardMatchesFilters({}, award));

console.log(`\n${failed === 0 ? "✅" : "❌"} ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
