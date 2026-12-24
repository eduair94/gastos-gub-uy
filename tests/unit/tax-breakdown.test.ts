/**
 * El desglose de impuestos sólo se muestra si es posible. Correr:
 *   npx tsx tests/unit/tax-breakdown.test.ts
 */
import assert from "node:assert/strict";
import { isPlausibleTax } from "../../app/utils/tax-breakdown";

// La compra 53193 mostraba «Impuestos US$ -1.094.275.799».
assert.equal(isPlausibleTax(1_094_280_000, 4_201), false);
// La compra 1167880 daba 676% de impuestos.
assert.equal(isPlausibleTax(22_695, 176_219), false);
assert.equal(isPlausibleTax(15_358, 18_736.76), true);
assert.equal(isPlausibleTax(1000, 1100), true);
assert.equal(isPlausibleTax(1000, 1000), true);
assert.equal(isPlausibleTax(1000, 999), true);
assert.equal(isPlausibleTax(0, 100), false);
assert.equal(isPlausibleTax(Number.NaN, 100), false);

console.log("tax-breakdown: ok");
