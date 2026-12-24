/**
 * El nombre de un llamado dice qué se compra. Los casos salen de `open_calls` del 24-12-2026.
 *
 * Run: npx tsx tests/unit/call-subject.test.ts
 */
import assert from "node:assert/strict";
import { buildAlertCard } from "../../shared/alerts/build-alert-content";
import { callReference, callSubject } from "../../shared/utils/call-subject";

const directa = { title: "Compra Directa 17123/2026", description: "CAMBIO DE 4 NEUMÁTICOS Y ALINEACIÓN. BOF1080" };
assert.equal(callSubject(directa), "CAMBIO DE 4 NEUMÁTICOS Y ALINEACIÓN. BOF1080");
assert.equal(callReference(directa), "Compra Directa 17123/2026");

// Todas las formas de título del feed son una referencia.
for (const title of [
  "Licitación Abreviada 28/2026", "Llamado a Expresiones de Interés 19/2026", "Llamado 1386577",
  "PFI - Licitación pública internacional 1/2026", "Concurso de Precios 7885/2026",
]) assert.equal(callSubject({ title, description: "Carne equina" }), "Carne equina", title);

// Un título que ya dice algo se respeta.
assert.equal(callSubject({ title: "Compra de 40 camas para el Hospital 2026", description: "x" }), "Compra de 40 camas para el Hospital 2026");

// Limpieza: comillas, saltos de línea, la raya rota y la puntuación final.
assert.equal(
  callSubject({ title: "Licitación Pública 25/2025", description: "\"Conservación de zonas verdes ¿ Zona 2 ¿ PAN DE\nAZÚCAR.-\"" }),
  "Conservación de zonas verdes – Zona 2 – PAN DE AZÚCAR",
);

// Corta en una palabra y lo marca.
const long = callSubject({ title: "Compra Directa 1/2026", description: "palabra ".repeat(60) }, 65);
assert.ok(long.length <= 65 && long.endsWith("palabra…"), long);

// Sin descripción queda la referencia, y no se repite debajo.
assert.equal(callSubject({ title: "Compra Directa 1/2026", description: " " }), "Compra Directa 1/2026");
assert.equal(callReference({ title: "Compra Directa 1/2026", description: "" }), null);
assert.equal(callSubject({}), "");

// El aviso que recibe una empresa nombra el objeto.
const card = buildAlertCard({
  compraId: "1", buyer: { name: "ANTEL" }, documents: [], items: [], classificationSet: [], ...directa,
}, { appBaseUrl: "https://example.com" });
assert.equal(card.objeto, callSubject(directa));

console.log("call-subject: OK");
