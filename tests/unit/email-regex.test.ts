/**
 * El lector de correos encuentra lo mismo de siempre y no se cuelga con una página enorme.
 *
 * Run: npx tsx tests/unit/email-regex.test.ts
 */
import assert from "node:assert/strict";
import { extractEmailsFromHtml } from "../../src/jobs/enrich/resolvers/website";
import { extractWebsiteContactDetails } from "../../src/jobs/enrich/website-contact-details";

const emails = (html: string) => extractEmailsFromHtml(html, "a.uy").map(c => c.email).sort();
assert.deepEqual(emails('<a href="mailto:Ventas@A.uy">x</a> juan.perez+obra@gmail.com, (info@b.com.uy). logo@2x.png'),
  ["info@b.com.uy", "juan.perez+obra@gmail.com", "ventas@a.uy"]);
assert.deepEqual(emails("a@b sin punto, @solo, x@.uy"), []);

// Medido: con la expresión anterior, 200 KB tardaban segundos y 4,3 MB no terminaban en 8 minutos.
const image = "iVBORw0KGgoAAAANSUhEUgAA".repeat(180_000);
for (const [label, run] of [["letras", image], ["puntos", "a.".repeat(2_000_000)], ["arrobas", "a@".repeat(1_000_000)], ["dominio", `a@${"a.".repeat(1_000_000)}`]] as const) {
  const started = Date.now();
  assert.deepEqual(emails(`<img src="data:image/png;base64,${run}"> contacto@a.uy`).slice(-1), ["contacto@a.uy"], label);
  const took = Date.now() - started;
  assert.ok(took < 5_000, `${label}: ${took} ms`);
}
const started = Date.now();
extractWebsiteContactDetails(`<footer><img src="data:image/png;base64,${image}">Tel 2900 1000</footer><p>${image}</p>`, "https://a.uy/");
assert.ok(Date.now() - started < 5_000, `detalles: ${Date.now() - started} ms`);
console.log("email-regex: OK");
