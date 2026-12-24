/**
 * Un organismo se reconoce y se encuentra por su ministerio o su sigla. Correr:
 *   npx tsx tests/unit/organism-body.test.ts
 */
import assert from "node:assert/strict";
import {
  bodiesNamedBy, organismLabel, organismMatches, organismOptionLabel, parentBody, UNNAMED_HEAD_OFFICES,
} from "../../shared/organism-body";
import { nameSearchFilter, organismSearchFilter } from "../../app/server/utils/query";

const HEAD = "Dirección General de Secretaría";

// Los ocho homónimos dejan de ser iguales.
const labels = UNNAMED_HEAD_OFFICES.map(id => organismLabel(id, HEAD));
assert.equal(new Set(labels).size, labels.length);
assert.equal(organismLabel("12-1", HEAD), "Ministerio de Salud Pública · Dirección General de Secretaría");

// Un nombre que ya dice quién es no cambia. Un dato ausente no inventa nada.
assert.equal(organismLabel("65-1", "Administración Nacional de Telecomunicaciones"), "Administración Nacional de Telecomunicaciones");
assert.equal(organismLabel("98-1", "Intendencia de Montevideo"), "Intendencia de Montevideo");
assert.equal(organismLabel(undefined, "X"), "X");
assert.equal(organismLabel("12-1", null), "");

assert.equal(organismOptionLabel("65-1", "Administración Nacional de Telecomunicaciones"), "Administración Nacional de Telecomunicaciones (ANTEL)");
assert.equal(organismOptionLabel("69-1", "Unidad Reguladora URSEA"), "Unidad Reguladora URSEA", "no repite la sigla");

// «Depende de» sólo cuando hay un cuerpo por encima.
assert.equal(parentBody("29-5")?.acronym, "ASSE");
assert.equal(parentBody("65-1"), null);
assert.equal(parentBody("98-1"), null);

const finds = (query: string, id: string, name: string) => organismMatches(id, name, query);
assert.ok(finds("antel", "65-1", "Administración Nacional de Telecomunicaciones"));
assert.ok(finds("ministerio de salud publica", "12-1", HEAD));
assert.ok(finds("asse rocha", "29-20", "Centro Departamental de Rocha"));
assert.ok(!finds("asse rocha", "29-21", "Centro Departamental de Salto"));
assert.ok(!finds("salud", "29-21", "Centro Departamental de Salto"), "una palabra suelta no trae el cuerpo entero");
assert.ok(finds("secretaria general", "12-1", HEAD), "el nombre propio sigue valiendo");
assert.ok(finds("", "12-1", HEAD));

// El servidor aplica la misma regla.
assert.deepEqual(bodiesNamedBy("MSP"), [{ inciso: "12", rest: "" }]);
assert.deepEqual(organismSearchFilter("intendencia rocha"), nameSearchFilter("intendencia rocha"));
const asse = JSON.stringify(organismSearchFilter("asse rocha"));
assert.match(asse, /"buyerId":\{"\$regex":"\^29-"\}/);
assert.equal(organismSearchFilter(""), null);

console.log("organism-body: OK");
