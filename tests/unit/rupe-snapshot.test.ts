// npx tsx tests/unit/rupe-snapshot.test.ts
import assert from "node:assert/strict";
import axios from "axios";
import { readRupeSources, needsRupeUpdate, rupeGeocodeFields, rupeUpdate } from "../../src/jobs/load-rupe";

const root = "https://catalogodatos.gub.uy";
const csv = Buffer.from("identificacion_prov;denominacion_social_prov;estado_prov\n12345678;Compañía;ACTIVO\n");
const resource = (file: string) => ({
  format: "CSV", size: csv.length, url: `${root}/dataset/a/resource/b/download/${file}.csv`,
});
const november = resource("rupe-noviembre-2026");
const january = resource("rupe-enero-2027");

async function main() {
  const previous = axios.defaults.adapter;
  const requests: string[] = [];
  const resources = [november, resource("diccionario_datos_rupe"), resource("rupe-setiembre-2026")];
  let reset = true;
  let interrupted = true;
  axios.defaults.adapter = async config => {
    const url = config.url!;
    requests.push(url);
    assert.equal(config.transitional?.clarifyTimeoutError, true, "El vencimiento debe llegar como ETIMEDOUT para reintentar.");
    const catalog = url.startsWith(`${root}/api/3/action/package_search`);
    if (!catalog) {
      assert.ok([november.url, january.url].includes(url), `Descarga de un padrón anterior: ${url}`);
      if (reset) {
        reset = false;
        throw Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" });
      }
      if (interrupted) {
        interrupted = false;
        throw Object.assign(new Error("stream has been aborted"), { code: "ERR_BAD_RESPONSE" });
      }
    }
    const data = catalog ? { success: true, result: { results: [{ resources }] } } : csv;
    return { config, data, headers: {}, status: 200, statusText: "OK" };
  };
  try {
    const first = await readRupeSources();
    assert.deepEqual(first.map(s => s.month), ["2026-11"]);
    assert.equal(first[0]!.text, csv.toString());
    assert.deepEqual(requests.slice(1), [november.url, november.url, november.url]);

    resources.unshift(january);
    assert.deepEqual((await readRupeSources()).map(s => s.month), ["2027-01"]);
    january.size++;
    await assert.rejects(readRupeSources(), /tamaño/);
    assert.deepEqual(requests.slice(-3), [january.url, january.url, january.url], "Una descarga corta se reintenta dos veces.");
    january.size--;
    resources.push(resource("rupe-enero-9999"), resource("no-rupe-marzo-2027"));
    assert.deepEqual((await readRupeSources()).map(s => s.month), ["2027-01"]);
    Object.assign(january, { hash: "00000000000000000000000000000000" });
    await assert.rejects(readRupeSources(), /suma de control/);
    Object.assign(january, { hash: "", size: null });
    await assert.rejects(readRupeSources(), /tamaño/);
    resources.length = 0;
    await assert.rejects(readRupeSources(), /padrón/);

    const row = {
      rut: "12345678", sourceMonth: "2026-11", estado: "ACTIVO", pais: "URUGUAY",
      denominacionSocial: "Compañía", normalizedName: "compania",
      domicilioFiscal: null, localidad: null, departamento: null,
    };
    // Otra carga puede haber actualizado el registro después de leerlo y antes de escribir.
    for (const sourceMonth of ["0000-00", "2026-11"]) {
      const source = { ...row, sourceMonth, denominacionSocial: "$ Empresa" };
      const loadedAt = new Date();
      const update = rupeUpdate(source, loadedAt);
      const [guard, skip, write] = update.$replaceWith.$cond;
      assert.deepEqual(guard.$or, [
        { $gt: ["$sourceMonth", sourceMonth] },
        { $and: [{ $eq: ["$sourceMonth", sourceMonth] }, { $gt: ["$loadedAt", loadedAt] }] },
      ]);
      assert.equal(skip, "$$ROOT");
      assert.deepEqual(write.$mergeObjects.slice(0, 2), ["$$ROOT", { $literal: source }]);
    }
    assert.equal(needsRupeUpdate(row, { ...row }), false);
    assert.equal(needsRupeUpdate(row, { ...row, geocodedAddress: "Vieja, Uruguay", lat: -34, lng: -55 }), true);
    assert.equal(needsRupeUpdate(row, { ...row, lat: -34, lng: -55 }), true);
    assert.equal(needsRupeUpdate(row, { ...row, sourceMonth: "2026-10" }), true);
    assert.equal(needsRupeUpdate(row, { ...row, estado: "EN INGRESO" }), true);
    assert.equal(needsRupeUpdate(row, { ...row, sourceMonth: "2026-12" }), false);

    const address = "$ Calle 1, Uruguay";
    const same = { $eq: [{ $ifNull: ["$geocodedAddress", null] }, { $literal: address }] };
    const fields = rupeGeocodeFields(address);
    for (const key of ["lat", "lng", "placeId", "geocodeConfidence", "geocodedAddress", "geocodedAt"] as const) {
      assert.deepEqual(fields[key], { $cond: [same, { $ifNull: [`$${key}`, null] }, null] });
      assert.equal(rupeGeocodeFields(null)[key], null);
    }
    assert.deepEqual(fields.geocodeStatus, { $cond: [same, { $ifNull: ["$geocodeStatus", "pending"] }, "pending"] });
  } finally {
    if (previous === undefined) delete axios.defaults.adapter;
    else axios.defaults.adapter = previous;
  }
  console.log("rupe-snapshot.test OK");
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
