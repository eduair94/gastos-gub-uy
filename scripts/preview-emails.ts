#!/usr/bin/env tsx
/**
 * Escribe un HTML por correo, con datos de ejemplo, para mirarlos en un navegador. No envía nada.
 *
 *   npm run preview-emails -- <carpeta>
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { EMAIL_SAMPLES } from "../tests/fixtures/emails/samples";

const folder = process.argv[2];
if (!folder) {
  console.error("Falta la carpeta: npm run preview-emails -- <carpeta>");
  process.exit(1);
}
const out = resolve(folder);
mkdirSync(out, { recursive: true });
for (const [name, mail] of Object.entries(EMAIL_SAMPLES)) writeFileSync(join(out, `${name}.html`), mail.html);
console.log(`${Object.keys(EMAIL_SAMPLES).length} correos en ${out}`);
