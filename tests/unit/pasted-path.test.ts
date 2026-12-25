import assert from "node:assert/strict";
import { pastedPathRedirect as fix } from "../../app/server/utils/pasted-path";

const cases: Array<[string, string]> = [
  ["/buyers/60-1,", "/buyers/60-1"],
  ["/buyers/60-1).", "/buyers/60-1"],
  ["/en/gastos/2023%2C?x=1", "/en/gastos/2023?x=1"],
  ["/contracts/adjudicacion-1210976%20", "/contracts/adjudicacion-1210976"],
  ["/products/4585%C2%BB", "/products/4585"],
  ["/suppliers/R/210778720012),", "/suppliers/R/210778720012"],
  ["/,", "/"],
];
for (const [from, to] of cases) {
  assert.equal(fix(from), to, from);
  assert.equal(fix(to), null, `la dirección corregida no vuelve a redirigir: ${to}`);
}
for (const same of ["/", "/contracts?search=a,", "/suppliers/X/ARGCUIT%2030-70859857-3.", "/suppliers/R/110436490017%20", "/suppliers/X/USA88-0189189%20(TIN)", "/suppliers/X/MEXITE-430714-KI0%20%28K-I-CERO%29", "/api/contracts/x,", "/_nuxt/a.", "/rss/x,"]) {
  assert.equal(fix(same), null, same);
}
// Nunca una dirección de otro dominio.
for (const evil of ["//evil.example,", "/\\evil.example,", "https://evil.example,"]) assert.equal(fix(evil), null, evil);

console.log("pasted-path: OK");
