/**
 * Un servicio con fallas seguidas se da por caído aunque otro siga respondiendo.
 *
 * Run: npx tsx tests/unit/service-watch.test.ts
 */
import assert from "node:assert/strict";
import { createServiceWatch } from "../../src/jobs/enrich/service-watch";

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
watch.reset();
assert.equal(watch.outage(), null);
watch.report("juez", false);
assert.equal(watch.outage(), null, "después de la pausa la cuenta empieza de cero");
console.log("service-watch: OK");
