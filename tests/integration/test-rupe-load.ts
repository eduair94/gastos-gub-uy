// TEST_MONGO_URI=mongodb://127.0.0.1:37999 npx tsx tests/integration/test-rupe-load.ts
// Usá un Mongo descartable. Cada prueba crea una base con nombre único.
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { once } from "node:events";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MongoClient } from "mongodb";

const uri = process.env.TEST_MONGO_URI ?? "";
assert.match(uri, /^mongodb:\/\/(?:127\.0\.0\.1|localhost):\d+$/);
const database = "rupe_test_" + randomUUID().replaceAll("-", "");
const header = "pais_prov;identificacion_prov;denominacion_social_prov;domicilio_fiscal;localidad_prov;departamento_prov;estado_prov\n";
const record = (rut: string, street: string) => `URUGUAY;${rut};"$ Empresa; SA";${street};Montevideo;Montevideo;ACTIVO\n`;

async function main() {
  const client = await MongoClient.connect(uri);
  const db = client.db(database);
  const registry = db.collection("rupe_registry");
  const dir = mkdtempSync(join(tmpdir(), "rupe-test-"));
  const file = join(dir, "rupe-noviembre-2026.csv");
  const run = (...args: string[]) => execFileSync(process.execPath, [
    require.resolve("tsx/cli"), join(__dirname, "../../src/jobs/load-rupe.ts"), ...args,
  ], {
    // Evitá que el archivo .env del proyecto reemplace la base de prueba.
    cwd: dir, env: { ...process.env, MONGODB_URI: uri + "/" + database },
    encoding: "utf8", stdio: "pipe",
  });
  try {
    await registry.createIndex({ rut: 1 }, { unique: true });
    const old = {
      sourceMonth: "2026-06", domicilioFiscal: "Calle 1", localidad: "Montevideo", departamento: "Montevideo",
      geocodedAddress: "Calle 1, Montevideo, Montevideo, Uruguay", lat: -34, lng: -56, placeId: "pin",
      geocodeStatus: "ok", extra: "conservar",
    };
    await registry.insertMany([
      { ...old, rut: "11111111" }, { ...old, rut: "22222222" },
      { ...old, rut: "33333333", sourceMonth: "2026-12" }, { ...old, rut: "44444444" },
    ]);
    const read = () => registry.find({}).sort({ rut: 1 }).toArray();
    const before = await read();
    writeFileSync(file, header + record("11111111", "Calle 1") + record("22222222", "Calle 2")
      + record("33333333", "Calle 3") + record("55555555", "$ Calle 5"));
    writeFileSync(join(dir, "rupe-agosto-2026.csv"), header + record("22222222", "Calle 8"));
    run("--dir=" + dir, "--dry-run");
    assert.deepEqual(await read(), before);
    run("--dir=" + dir);
    const after = await read();
    assert.equal(after.length, 5);
    const [same, moved, newer, absent, inserted] = after;
    assert.equal(same.sourceMonth, "2026-11");
    assert.deepEqual([same.lat, same.lng, same.placeId, same.geocodeStatus], [-34, -56, "pin", "ok"]);
    assert.equal(moved.domicilioFiscal, "Calle 2");
    assert.equal(moved.extra, "conservar");
    assert.deepEqual([moved.lat, moved.lng, moved.placeId, moved.geocodedAddress, moved.geocodeStatus],
      [null, null, null, null, "pending"]);
    assert.deepEqual(newer, before[2]);
    assert.deepEqual(absent, before[3]);
    assert.equal(inserted.denominacionSocial, "$ Empresa; SA");
    assert.equal(inserted.domicilioFiscal, "$ Calle 5");
    assert.equal(inserted.geocodeStatus, "pending");
    run("--file=" + file);
    assert.deepEqual(await read(), after, "Repetir la carga no cambia ni las fechas.");

    // El domicilio cambia mientras el servicio de mapas procesa la consulta.
    const maps = createServer(async (req, res) => {
      const address = new URL(req.url!, "http://localhost").searchParams.get("address");
      if (address?.startsWith("Calle 2,")) {
        await registry.updateOne({ rut: "22222222" }, { $set: { domicilioFiscal: "Calle 9" } });
      }
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ status: "OK", results: [{
        geometry: { location: { lat: -34, lng: -56 } },
        address_components: [{ short_name: "UY", types: ["country"] }],
      }] }));
    });
    maps.listen(0, "127.0.0.1");
    await once(maps, "listening");
    try {
      const socket = maps.address();
      assert.ok(socket && typeof socket !== "string");
      await promisify(execFile)(process.execPath, [
        require.resolve("tsx/cli"), join(__dirname, "../../src/jobs/geocode-rupe.ts"), "--sleep=0",
      ], {
        cwd: dir, env: { ...process.env, MONGODB_URI: uri + "/" + database, MAPS_PROXY_URL: "http://127.0.0.1:" + socket.port },
      });
    } finally {
      maps.close();
    }
    const resolved = await read();
    assert.equal(resolved[4].geocodeStatus, "ok");
    assert.equal(resolved[1].domicilioFiscal, "Calle 9");
    assert.equal(resolved[1].geocodeStatus, "pending", "La respuesta anterior no sirve para Calle 9.");
    assert.equal(resolved[1].lat, null);

    // Un identificador extranjero comparte dígitos con un RUT. El orden del archivo no decide la identidad.
    const domestic = record("11111111", "Calle 1");
    const foreign = ["ARGENTINA", "11-111111", "Otra empresa", "Calle 3", "Rosario", "Santa Fe", "ACTIVO"].join(";") + "\n";
    for (const rows of [domestic + foreign, foreign + domestic, domestic + record("11111111", "Otra calle")]) {
      writeFileSync(file, header + rows + record("55555555", "$ Calle 5"));
      run("--file=" + file);
      assert.deepEqual(await read(), resolved);
    }
    const future = join(dir, "rupe-enero-9999.csv");
    writeFileSync(future, header + domestic);
    assert.throws(() => run("--file=" + future), /futuro/);
    assert.deepEqual(await read(), resolved);

    // Se adelantó una corrección del mismo mes. La carga que empezó antes no puede taparla.
    const corrected = new Date(Date.now() + 60_000);
    await registry.updateOne({ rut: "11111111" }, { $set: { loadedAt: corrected, estado: "EN INGRESO" } });
    const concurrent = await read();
    writeFileSync(file, header + domestic);
    run("--file=" + file);
    assert.deepEqual(await read(), concurrent);

    const invalid = [
      "identificacion_prov;denominacion_social_prov;estado_prov\n11111111;Empresa;ACTIVO\n",
      header + record("11111111", "Otra") + "URUGUAY;22222222;Empresa;Sin terminar",
      header + 'URUGUAY;11111111;Empresa;Calle;Montevideo;Montevideo;"ACTIVO',
      header,
    ];
    for (const text of invalid) {
      writeFileSync(file, text);
      assert.throws(() => run("--file=" + file), /RUPE|CSV/);
      assert.deepEqual(await read(), concurrent, "Un CSV incompleto no cambia el padrón.");
    }
    console.log("test-rupe-load OK");
  } finally {
    await db.dropDatabase();
    await client.close();
    rmSync(dir, { recursive: true });
  }
}
main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
