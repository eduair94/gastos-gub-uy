import assert from "node:assert/strict";
import { undocumentedParams } from "../../app/server/utils/undocumented-params";

assert.deepEqual(undocumentedParams("/api/contracts?minAmount=10&amountFrom=5&tag=award&tag=tender"), ["minAmount"]);
assert.deepEqual(undocumentedParams("/api/contracts?search=puente&page=2&limit=5"), []);
assert.deepEqual(undocumentedParams("/api/no-existe?x=1"), [], "una dirección sin documentar no se opina");
assert.deepEqual(undocumentedParams("/api/contracts?a%0D%0Ab=1"), [], "un salto de línea no llega a una cabecera");

console.log("undocumented-params: OK");
