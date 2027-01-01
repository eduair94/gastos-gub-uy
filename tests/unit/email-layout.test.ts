/** Todos los correos usan shared/email/layout.ts, y sus colores son los del sitio. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { EMAIL_DARK, EMAIL_LIGHT } from "../../shared/email/layout";
import { EMAIL_SAMPLES } from "../fixtures/emails/samples";

const ROOT = join(__dirname, "../..");
const read = (file: string) => readFileSync(join(ROOT, file), "utf8");

// ── Los colores son los de _tokens.scss ─────────────────────────────────
const [light, dark] = read("app/assets/scss/_tokens.scss").split(".v-theme--contribuyenteDark");
const token = (css: string, name: string) => new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`).exec(css)?.[1];
for (const [name, value] of Object.entries(EMAIL_LIGHT)) assert.equal(value, token(light!, name), `claro: --${name}`);
for (const [name, value] of Object.entries(EMAIL_DARK)) assert.equal(value, token(dark!, name), `oscuro: --${name}`);

// ── Cada correo ─────────────────────────────────────────────────────────
for (const [name, mail] of Object.entries(EMAIL_SAMPLES)) {
  const { html } = mail;
  assert.match(html, /^<!doctype html>\n<html lang="(es|en)">/, name);
  assert.match(html, /name="viewport" content="width=device-width/, name);
  assert.match(html, /<h1 class="e-title"/, name);
  assert.match(html, /max-width:600px/, name);
  assert.doesNotMatch(html, /undefined|\[object/, name);
  assert.doesNotMatch(html, /<b>&|<img/, `${name}: un texto de afuera escribe HTML`);
  assert.equal(html.match(/<table/g)?.length, html.match(/<\/table>/g)?.length, `${name}: tablas sin cerrar`);
  // Un ancho fijo mayor que el teléfono lo hace correr de costado. El de Outlook va en un comentario.
  const widths = [...html.replace(/<!--[^]*?-->/g, "").matchAll(/(?<!max-)width(?:="|:)(\d+)(?:"|px)/g)].map(m => Number(m[1]));
  assert.ok(widths.every(w => w <= 100), `${name}: ancho fijo ${Math.max(...widths)}`);
  // Gmail corta el mensaje a los 102 KB y descarta una hoja de más de 8 KB.
  assert.ok(Buffer.byteLength(html) < 60_000, `${name}: ${Buffer.byteLength(html)} bytes`);
  for (const [, css] of html.matchAll(/<style>([^]*?)<\/style>/g)) assert.ok(css!.length < 8_000, name);
  assert.ok(mail.text.length > 20 && !mail.text.includes("undefined"), `${name}: texto plano`);
}
for (const name of ["alerta", "cambio", "recordatorio", "adjudicado", "convenio", "campania", "boletin-diario", "boletin-semanal"]) {
  assert.match(EMAIL_SAMPLES[name]!.html, /unsubscribe\?token=ejemplo/, `${name}: sin baja`);
}
assert.match(EMAIL_SAMPLES["seguimiento"]!.text, /escribí combustibles-enero-2027/, "el texto dice cómo retirarlo");

// ── Nadie arma su propio documento ──────────────────────────────────────
const files = execFileSync("git", ["ls-files", "src", "shared", "app/server"], { cwd: ROOT, encoding: "utf8" }).split("\n").filter(f => f.endsWith(".ts"));
const senders = files.filter(f => /Mailer\(\)|\bsubject\b/.test(read(f)));
assert.ok(senders.length > 5, "la búsqueda encuentra a quienes envían");
for (const file of senders) {
  assert.doesNotMatch(read(file), /<!doctype html>|\bhtml:\s*[`"'][^`"']*</i, `${file} arma su propio HTML: usá shared/email/layout.ts`);
}

console.log(`email-layout: ok (${Object.keys(EMAIL_SAMPLES).length} correos)`);
