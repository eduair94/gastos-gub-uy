import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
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

// Una dirección cortada («/buyers/60-1%E1») no se puede decodificar y `decodeURIComponent` falla: daba 500.
// El enrutador ya decodifica los parámetros de una página. En la API, `getRouterParam` con `decode` no falla.
for (const dir of ["pages", "server/api"]) {
  const root = join(__dirname, "../../app", dir);
  for (const file of readdirSync(root, { recursive: true, encoding: "utf8" }).filter(name => /\.(vue|ts)$/.test(name))) {
    assert.ok(!/\bdecodeURIComponent\(/.test(readFileSync(join(root, file), "utf8")), `${dir}/${file} da 500 con una dirección cortada`);
  }
}

console.log("pasted-path: OK");
