import assert from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildRegistryRow } from "../../src/jobs/seed-rupe-only/build-row";
import {
  awardedRutSet,
  buildAwardedReconciliation,
  buildRegistryUpsert,
  normalizeRupeRut,
  seedableRupeRut,
} from "../../src/jobs/seed-rupe-only/operations";

const rut = "210002980010";
assert.equal(normalizeRupeRut("R/21.000.298-0010"), rut);
assert.equal(seedableRupeRut("21.000.298-0010", new Set()), rut);
assert.equal(seedableRupeRut("R/21.000.298-0010", new Set([rut])), null);
assert.equal(seedableRupeRut("R/", new Set()), null);

// Quien ganó en cualquier grafía queda afuera de «sin adjudicaciones», aunque no tenga ficha.
const awarded = awardedRutSet([`R${rut}`, "R/220666780010 ", "sin id", null]);
assert.equal(seedableRupeRut(rut, awarded), null);
assert.equal(seedableRupeRut("220666780010", awarded), null);
assert.equal(seedableRupeRut("217463520014", awarded), "217463520014");
assert.throws(() => awardedRutSet([]), /ningún RUT adjudicado/);
assert.throws(() => awardedRutSet([null, ""]), /ningún RUT adjudicado/);
const seedJob = readFileSync(join(__dirname, "../../src/jobs/seed-rupe-only-contacts.ts"), "utf8");
assert.match(seedJob, /const supplierIds = await db\.collection\("releases"\)\.distinct\("awards\.suppliers\.id"\);\s+const awardedRuts = awardedRutSet\(supplierIds\);/);
assert.match(seedJob, /chunk\(await confirmedWinners\(supplierIds\), 5000\)/);
assert.doesNotMatch(seedJob, /updateMany\(/, "El cruce mensual no reescribe las fichas guardadas.");
assert.match(seedJob, /countDocuments\(reconciliation\.filter\)/);
assert.ok(seedJob.includes("buildAwardedReconciliation(batch)") && seedJob.includes("await flushPending()"));
assert.ok(
  seedJob.indexOf("buildAwardedReconciliation(batch)") < seedJob.indexOf("await flushPending()"),
  "comprueba las marcas antes de sembrar",
);

const row = buildRegistryRow({
  rut,
  denominacionSocial: "ACME S.A.",
  domicilioFiscal: "Av. Italia 1234",
  localidad: "Maldonado",
  departamento: "Maldonado",
  estado: "ACTIVO",
  lat: -34.9,
  lng: -54.9,
  location: { type: "Point", coordinates: [-54.9, -34.9] },
  placeId: "ChIJ123",
  geocodeStatus: "ok",
});
const upsert = buildRegistryUpsert(row);
assert.deepEqual(upsert.updateOne.filter, { supplierId: `R/${rut}` });
assert.strictEqual(upsert.updateOne.update.$set, row);
assert.equal(upsert.updateOne.upsert, true);
assert.deepEqual(upsert.updateOne.update.$setOnInsert, {
  status: "registry",
  priorityScore: 0,
  emails: [],
  primaryEmail: null,
  website: null,
  websiteSource: null,
  phone: null,
  phoneSource: null,
  hours: null,
  mapsUrl: null,
  rubros: [],
  enrichedAt: null,
});
for (const protectedField of ["status", "emails", "primaryEmail", "website", "phone", "hours", "mapsUrl", "rubros", "enrichedAt"]) {
  assert.equal(protectedField in upsert.updateOne.update.$set, false, `${protectedField} must not be overwritten on match`);
}

assert.deepEqual(buildAwardedReconciliation([rut]), {
  filter: { neverAwarded: true, rut: { $in: [rut] } },
  update: { $set: { neverAwarded: false } },
});

console.log("ok: seed-rupe-only operations");
