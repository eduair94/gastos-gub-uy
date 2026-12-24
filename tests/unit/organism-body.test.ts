/**
 * Un organismo se reconoce y se encuentra por su ministerio o su sigla. Correr:
 *   npx tsx tests/unit/organism-body.test.ts
 */
import assert from "node:assert/strict";
import {
  bodiesNamedBy, organismFilter, organismLabel, organismMatches, organismOptionLabel, parentBody, UNNAMED_HEAD_OFFICES,
} from "../../shared/organism-body";
import { buildContractFilters } from "../../app/server/api/contracts/index.get";
import { organismRankStages, toRankedOrganisms } from "../../app/server/utils/organism-rank";
import { nameSearchFilter, organismSearchFilter, toNameCandidates } from "../../app/server/utils/query";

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

assert.equal(organismOptionLabel(["65-1"], "Administración Nacional de Telecomunicaciones"), "Administración Nacional de Telecomunicaciones (ANTEL)");
assert.equal(organismOptionLabel(["69-1"], "Unidad Reguladora URSEA"), "Unidad Reguladora URSEA", "no repite la sigla");

assert.equal(organismOptionLabel(["13-6", "15-3"], "Instituto Nacional de Alimentación"), "Instituto Nacional de Alimentación", "está en dos ministerios");
assert.equal(organismOptionLabel([], "X"), "X");

// «Depende de» sólo cuando hay un cuerpo por encima.
assert.equal(parentBody("29-5")?.acronym, "ASSE");
assert.equal(parentBody("65-1"), null);
assert.equal(parentBody("98-1"), null);

assert.equal(parentBody("31-1", "Universidad Tecnológica del Uruguay"), null, "no depende de sí misma");
assert.equal(parentBody("31-2", "Instituto Tecnológico Regional Oeste")?.acronym, "UTEC");

const finds = (query: string, id: string, name: string) => organismMatches(id, name, query);
assert.ok(finds("antel", "65-1", "Administración Nacional de Telecomunicaciones"));
assert.ok(finds("ministerio de salud publica", "12-1", HEAD));
assert.ok(finds("asse rocha", "29-20", "Centro Departamental de Rocha"));
assert.ok(!finds("asse rocha", "29-21", "Centro Departamental de Salto"));
assert.ok(!finds("salud", "29-21", "Centro Departamental de Salto"), "una palabra suelta no trae el cuerpo entero");
assert.ok(!finds("de salud", "29-21", "Centro Departamental de Salto"), "un conector no es una segunda palabra");
assert.ok(finds("ministerio salud secretaria", "12-1", HEAD));
assert.ok(finds(organismLabel("12-1", HEAD), "12-1", HEAD), "lo que el sitio muestra se encuentra");
assert.ok(!finds(organismLabel("12-1", HEAD), "11-1", HEAD));
assert.ok(finds("ministerio del interior", "4-34", "Dirección Nacional de Asuntos Sociales"));
assert.ok(!finds("ministerio del interior", "12-9", "Red de Hospitales del Interior"), "otro ministerio no cuenta");
assert.ok(finds("jutep", "34-1", "Junta de Transparencia y Etica Publica"));
assert.ok(finds("secretaria general", "12-1", HEAD), "el nombre propio sigue valiendo");
assert.ok(finds("", "12-1", HEAD));

// El servidor aplica la misma regla.
assert.deepEqual(bodiesNamedBy("MSP"), [{ inciso: "12", rest: "" }]);
assert.deepEqual(organismSearchFilter("intendencia rocha"), nameSearchFilter("intendencia rocha"));
const asse = JSON.stringify(organismSearchFilter("asse rocha"));
assert.match(asse, /"buyerId":\{"\$regex":"\^29-"\}/);
assert.equal(organismSearchFilter(""), null);

// El valor que da `/api/contracts/filters` para una oficina homónima es un id, y `buyers` lo acepta.
const clauses = (query: Record<string, unknown>) => JSON.stringify(buildContractFilters(query).and);
assert.equal(clauses({ buyers: "12-1" }), clauses({ buyerIds: "12-1" }));
assert.match(clauses({ buyers: "Intendencia de Rocha" }), /"buyer\.name"/);
assert.deepEqual(organismFilter("12-1", HEAD), { buyerIds: "12-1" });
assert.deepEqual(toNameCandidates((organismFilter(null, "Combustible, Alcohol") as { buyers: string }).buyers), ["Combustible, Alcohol"]);

// Dos oficinas homónimas no se suman en un ranking.
assert.deepEqual(
  toRankedOrganisms([{ id: "12-1", name: HEAD, value: 2, count: 1 }, { id: "11-1", name: HEAD, value: 1, count: 1 }, { name: null }])
    .map(o => o.name),
  [organismLabel("12-1", HEAD), organismLabel("11-1", HEAD)],
);
assert.deepEqual((organismRankStages("$x", 5)[0] as { $group: { _id: unknown } }).$group._id, { $ifNull: ["$buyer.id", "$buyer.name"] });

console.log("organism-body: OK");
