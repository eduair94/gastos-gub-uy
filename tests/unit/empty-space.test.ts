/**
 * El medidor de espacio vacío cubre todas las páginas y la escala tiene tope. Correr:
 *   npx tsx tests/unit/empty-space.test.ts
 *
 * La medición en navegador es `npm run check:empty-space`.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { vpSources } from "../../app/data/investigaciones-vivienda";
import { pressSourceItem } from "../../app/utils/press-source";
import { LIMITS, SCREENS } from "../../scripts/lib/empty-space-limits.mjs";
import { PANELS, UNMEASURED } from "../../scripts/lib/page-panels.mjs";
import { EXAMPLES, listPageRoutes, routeOf } from "../../scripts/lib/page-routes.mjs";

assert.equal(routeOf("index.vue"), "/");
assert.equal(routeOf("buyers\\index.vue"), "/buyers");
assert.equal(routeOf("buyers/[id].vue"), "/buyers/[id]");

// Cada archivo de `app/pages` da una dirección. `listPageRoutes` tira si falta un ejemplo.
const routes = listPageRoutes();
assert.ok(routes.length > 100, `sólo ${routes.length} rutas`);
assert.equal(new Set(routes.map(r => r.path)).size, routes.length);
for (const r of routes) {
  assert.ok(existsSync(`app/pages/${r.file}`), r.file);
  assert.ok(!r.path.includes("["), r.path);
}
// Las páginas con sesión se nombran aparte: medirlas sin cuenta mide el ingreso.
assert.deepEqual(
  routes.filter(r => r.session).map(r => r.route),
  routes.filter(r => r.route === "/app" || r.route.startsWith("/app/")).map(r => r.route),
);
// Un ejemplo de una ruta borrada sobra.
assert.deepEqual(Object.keys(EXAMPLES).filter(e => !routes.some(r => r.route === e)), []);

// Los topes no suben: el que los suba tiene que pasar por acá.
assert.ok(LIMITS.band <= 160 && LIMITS.column <= 320 && LIMITS.map <= 0.75, JSON.stringify(LIMITS));
assert.ok(LIMITS.panelBand <= 36 && LIMITS.scroller >= 0.5, JSON.stringify(LIMITS));
assert.ok(SCREENS.some(s => s.width >= 1400) && SCREENS.some(s => s.width <= 400));

// Lo que se abre con un clic también se mide. El formulario de clave del asistente se publicó
// aplastando la charla porque el control miraba sólo la página recién cargada.
const withPanel = ["components", "layouts", "pages"].flatMap(dir =>
  readdirSync(join("app", dir), { recursive: true, encoding: "utf8" })
    .filter(f => f.endsWith(".vue") && /<(Lazy)?(SiteDialog|v-dialog|v-navigation-drawer|v-bottom-sheet)\b/.test(readFileSync(join("app", dir, f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "")))
    .map(f => `${dir}/${f.replaceAll("\\", "/")}`));
const listed = new Set([...PANELS.map(p => p.file), ...Object.keys(UNMEASURED)]);
assert.deepEqual(withPanel.filter(f => !listed.has(f)), [], "agregalo a scripts/lib/page-panels.mjs");
assert.deepEqual([...listed].filter(f => !withPanel.includes(f)), [], "sobra en scripts/lib/page-panels.mjs");

// Un envoltorio `display: contents` no tiene caja: su texto cuenta por el primer ancestro que la tiene.
// Sin esto, las tablas de /investigaciones/suicidios se medían como un hueco de 336px.
assert.match(readFileSync("scripts/lib/empty-space.mjs", "utf8"), /while \(style\(el\)\.display === 'contents'\) el = el\.parentElement/);

// La escala de espacios termina en 4rem.
const tokens = readFileSync("app/assets/scss/_tokens.scss", "utf8");
const scale = [...tokens.matchAll(/--s-\d+: ([\d.]+)rem/g)].map(m => Number(m[1]));
assert.equal(scale.length, 9);
assert.ok(Math.max(...scale) <= 4, `la escala llega a ${Math.max(...scale)}rem`);

// Una fuente sin `label` se publicaba como un enlace en blanco.
assert.deepEqual(
  pressSourceItem({ outlet: "IMPO", title: "Ley 18.795", url: "https://impo.com.uy", date: "2011-08-17" }),
  { label: "IMPO — Ley 18.795", url: "https://impo.com.uy", note: "2011-08-17" },
);
assert.ok(!("note" in pressSourceItem({ outlet: "IMPO", title: "Ley", url: "https://impo.com.uy" })));
assert.ok(vpSources().length > 0 && vpSources().every(s => s.label.length > 10 && s.url.startsWith("https://")));

console.log("empty-space: ok");
