/**
 * La etiqueta de la tarjeta para redes está traducida en todas las páginas. Correr:
 *   npx tsx tests/unit/share-kicker.test.ts
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { shareKicker } from "../../app/utils/share-kicker";

assert.equal(shareKicker("Proveedor", "en"), "Supplier");
assert.equal(shareKicker("Proveedor", "es"), "Proveedor");
// Lo que la página ya tradujo pasa igual.
assert.equal(shareKicker("Investigation · Series", "en"), "Investigation · Series");

/** Las etiquetas escritas como texto dentro de una llamada a `useSeo`. */
const literals = new Set<string>();
for (const file of readdirSync("app/pages", { recursive: true, encoding: "utf8" })) {
  if (!file.endsWith(".vue")) continue;
  const src = readFileSync(`app/pages/${file}`, "utf8");
  for (const at of src.matchAll(/useSeo\(/g)) {
    let depth = 0;
    let end = at.index;
    do {
      const c = src[end + at[0].length - 1];
      if (c === "(") depth++;
      if (c === ")") depth--;
      end++;
    } while (depth > 0 && end < src.length);
    const kicker = src.slice(at.index, end + at[0].length).match(/kicker: (.*)/)?.[1] ?? "";
    if (!kicker.includes("t(")) for (const m of kicker.matchAll(/'([^']+)'/g)) literals.add(m[1]!);
  }
}
assert.ok(literals.size > 20, `sólo ${literals.size} etiquetas`);
const missing = [...literals].filter(k => k !== "RSS" && shareKicker(k, "en") === k);
assert.deepEqual(missing, []);

console.log(`share-kicker: ok (${literals.size} etiquetas)`);
