/**
 * Un servicio con fallas seguidas se da por caído aunque otro siga respondiendo.
 *
 * Run: npx tsx tests/unit/service-watch.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createServiceWatch, LONG_OUTAGE_MS, SHORT_OUTAGE_MS } from "../../src/jobs/enrich/service-watch";

const watch = createServiceWatch(3);
watch.report("juez", false);
watch.report("juez", false);
watch.report("juez", true);
watch.report("juez", false);
watch.report("juez", false);
assert.equal(watch.outage(), null, "un éxito corta la racha");
watch.report("buscador", true);
watch.report("juez", false);
assert.equal(watch.outage(), "juez: 3 fallas seguidas", "el buscador sano no tapa al juez");
watch.report("juez", true);
assert.equal(watch.outage(), "juez: 3 fallas seguidas", "un éxito tardío no borra la caída");
watch.settle();
assert.equal(watch.outage(), null);
watch.report("juez", false);
assert.equal(watch.outage(), null, "después de la pausa la cuenta empieza de cero");

// El aviso lleva la falla. El 01-01-2027 GASTOS-GUB-X decía «10 fallas seguidas» y nada guardaba el motivo.
const explained = createServiceWatch(2);
explained.report("confirmación", false, new Error("claude-agent 500 agent_failed:\n  sin detalle"));
explained.report("confirmación", false, new Error("claude-agent 500 agent_failed:\n  sin detalle"));
assert.equal(explained.outage(), "confirmación: 2 fallas seguidas (la última: claude-agent 500 agent_failed: sin detalle)");
const long = createServiceWatch(1);
long.report("juez", false, "x".repeat(5_000));
assert.ok(long.outage()!.length < 260, "un motivo largo se corta");

// Un reinicio de segundos no es una caída (GASTOS-GUB-X). `run` es una tanda: una búsqueda por ficha.
const SILENT = { alert: false, waitMs: SHORT_OUTAGE_MS };
const ALERT = { alert: true, waitMs: LONG_OUTAGE_MS };
let clock = 0;
const job = (limit = 10) => {
  const w = createServiceWatch(limit, () => clock);
  return (size: number, ok: boolean) => {
    for (let i = 0; i < size && !w.outage(); i++) w.report("buscador", ok);
    return w.outage() ? w.settle() : null;
  };
};
let run = job();
assert.deepEqual(run(100, false), SILENT, "el primer corte espera poco y no avisa");
assert.equal(run(100, true), null);
clock += LONG_OUTAGE_MS;
assert.deepEqual(run(100, false), SILENT, "otro corte aislado, con búsquedas buenas en el medio");
assert.deepEqual(run(100, false), ALERT, "el corte sigue");
assert.deepEqual(run(100, false), ALERT, "y sigue avisando mientras dure");

// Un buscador que contesta un rato y se bloquea de nuevo no es un reinicio.
run = job();
run(100, false);
run(30, true);
assert.deepEqual(run(100, false), ALERT, "dos cortes en menos de una hora");

// Con el tope diario cumplido las tandas son chicas: la caída se junta entre varias y tiene que avisar igual.
for (const size of [1, 5, 9]) {
  run = job();
  const cuts = [];
  for (let i = 0; i < 40; i++) {
    clock += LONG_OUTAGE_MS;
    const cut = run(size, false);
    if (cut) cuts.push(cut.alert);
  }
  assert.ok(cuts.length > 1);
  assert.deepEqual(cuts, cuts.map((_, i) => i > 0), `tandas de ${size}: avisa desde el segundo corte`);
}

const source = readFileSync(join(__dirname, "../../src/jobs/enrich-supplier-contacts.ts"), "utf8");
assert.match(source, /watch\.settle\(\);[\s\S]{0,120}if \(alert\) await alertJobFailure\(/);
console.log("service-watch: OK");
