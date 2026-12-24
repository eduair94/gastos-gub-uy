/**
 * Texto de un acta en PDF (shared/acta-pdf-text.ts).
 * Corré: npx tsx tests/unit/test-acta-pdf-text.ts
 */
import assert from "node:assert/strict";
import zlib from "node:zlib";
import { extractActaText } from "../../shared/acta-pdf-text";

const object = (id: number, dict: string, body: Buffer): Buffer =>
  Buffer.concat([Buffer.from(`${id} 0 obj\n<<${dict}>>\nstream\n`), body, Buffer.from("\nendstream\nendobj\n")]);
const hex = (text: string): string => `<${Buffer.from(text, "latin1").toString("hex")}>Tj ET`;

const image = Buffer.from("(texto falso dentro de una imagen) Tj ET ".repeat(50));
const pdf = Buffer.concat([
  object(1, "/Length 1", Buffer.from(hex("Ofertas presentadas"))),
  object(2, "/Type /XObject /Subtype /Image /Filter /FlateDecode", zlib.deflateSync(image)),
  object(3, "/Subtype/Image/Filter/DCTDecode", image),
  // Va justo después de una imagen: el diccionario anterior no la alcanza.
  object(4, "/Filter/FlateDecode", zlib.deflateSync(Buffer.from("(GRAMA LTDA.) Tj ET"))),
]);
assert.equal(extractActaText(pdf), "Ofertas presentadas\nGRAMA LTDA.");

// Un acta escaneada: 300 MB de imágenes descomprimidas. Leerlas agotaría la memoria del job.
const page = zlib.deflateSync(Buffer.alloc(30_000_000, 0x28));
const scanned = Buffer.concat([...Array.from({ length: 10 }, (_, i) => object(i + 1, "/Subtype /Image", page)), object(11, "", Buffer.from(hex("ACTA")))]);
const before = process.memoryUsage().rss;
assert.equal(extractActaText(scanned), "ACTA");
assert.ok(process.memoryUsage().rss - before < 100_000_000, "las imágenes no se descomprimen");

console.log("✓ texto del acta: todo en verde");
