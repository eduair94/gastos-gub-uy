#!/usr/bin/env tsx

/**
 * Load ARCE's Registro Único de Proveedores del Estado (RUPE) into
 * `rupe_registry`.
 *
 * RUPE is Uruguay open data (updated monthly): every provider registered to sell
 * to the state, with RUT, legal name, fiscal address, locality, department and
 * registry status. Source dataset:
 *   https://catalogodatos.gub.uy/dataset/arce-registro-unico-de-proveedores-del-estado-rupe-2026
 *
 * El directorio busca los dígitos del identificador. Si dos fichas del mismo mes
 * comparten esos dígitos y difieren en sus datos, la carga conserva la ficha anterior.
 * This job only loads the registry; geocoding is a separate pass (geocode-rupe.ts)
 * and the RUT/name join happens at enrichment time (enrich/resolvers/rupe.ts).
 *
 * La carga conserva las coordenadas si el domicilio coincide con el geocodificado.
 * Cuando cambia el domicilio, quita el marcador anterior hasta que llegue el nuevo.
 *
 * The dataset ships one CSV per month; when several are present we keep the
 * LATEST month's row per RUT (freshest estado + address).
 *
 * Usage:
 *   npx tsx src/jobs/load-rupe.ts                 # último padrón mensual de ARCE
 *   npx tsx src/jobs/load-rupe.ts --dir=rupe      # load already-downloaded CSVs from a folder
 *   npx tsx src/jobs/load-rupe.ts --file=x.csv    # load a single local CSV
 *   npx tsx src/jobs/load-rupe.ts --dry-run       # parse + report, write nothing
 */

import axios from "axios";
import { createHash } from "node:crypto";
import * as fs from "fs";
import * as path from "path";
import { connectToDatabase, disconnectFromDatabase } from "../../shared/connection/database";
import { RupeRegistryModel, type IRupeRegistry } from "../../shared/models/rupe_registry";
import { normalizeText } from "../../shared/utils/text";
import { withMapsRetry } from "./enrich/backends";
import { rupeGeocodeQuery } from "./enrich/rupe-address";

const CATALOG = "https://catalogodatos.gub.uy";
const SEARCH = `${CATALOG}/api/3/action/package_search?q=name%3Aarce-registro-unico-de-proveedores-del-estado-rupe-*&rows=5&sort=metadata_modified%20desc`;
const RETRY = { attempts: 3, baseDelayMs: 1000, maxDelayMs: 10000 };
// Axios informa ETIMEDOUT en vez de ECONNABORTED para que el vencimiento admita reintento.
const transitional = { clarifyTimeoutError: true };

interface Resource {
  format: string;
  url: string;
  size: number | null;
  hash?: string | undefined;
}

// Spanish month name (as it appears in the filename) → 2-digit month.
const MONTHS: Record<string, string> = {
  enero: "01", febrero: "02", marzo: "03", abril: "04", mayo: "05", junio: "06",
  julio: "07", agosto: "08", septiembre: "09", setiembre: "09", octubre: "10",
  noviembre: "11", diciembre: "12",
};

function arg(name: string): string | undefined {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : undefined;
}
function flag(name: string): boolean {
  return process.argv.includes(`--${name}`);
}

/** RFC4180-ish parser with a configurable delimiter (RUPE uses ';'). */
function parseCsv(text: string, delim: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1); // strip BOM
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      }
      else field += c;
    }
    else if (c === '"') inQuotes = true;
    else if (c === delim) { row.push(field); field = ""; }
    else if (c === "\r") { /* handled by \n */ }
    else if (c === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
    else field += c;
  }
  if (inQuotes) throw new Error("El CSV del RUPE termina dentro de un campo entre comillas.");
  if (field.length > 0 || row.length > 0) { row.push(field); rows.push(row); }
  return rows;
}

const digits = (s: string): string => (s || "").replace(/\D/g, "");

/** Trim; treat empty or the "Sin dato" sentinel as null. */
function sd(v: string | undefined): string | null {
  const t = (v ?? "").trim();
  if (!t || t.toLowerCase() === "sin dato") return null;
  return t;
}

/** `YYYY-MM` from a `rupe-<mes>-YYYY.csv` filename, else "" (sorts last). */
function monthFromFilename(file: string): string {
  const m = file.toLowerCase().match(/rupe-([a-zé]+)-(\d{4})/);
  if (!m) return "";
  const mm = MONTHS[m[1]];
  return mm ? `${m[2]}-${mm}` : "";
}

function currentMonth(): string {
  return new Date().toLocaleDateString("sv-SE", { timeZone: "America/Montevideo" }).slice(0, 7);
}

interface RupeRow {
  rut: string;
  pais: string;
  denominacionSocial: string;
  normalizedName: string;
  domicilioFiscal: string | null;
  localidad: string | null;
  departamento: string | null;
  estado: string;
  sourceMonth: string;
}

/** Parse one CSV's rows into RupeRow[], mapping by header name. */
function parseFile(text: string, sourceMonth: string): RupeRow[] {
  const rows = parseCsv(text, ";");
  if (!rows.length) return [];
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const idx = new Map(header.map((h, i) => [h, i] as const));
  const col = (row: string[], h: string): string => {
    const i = idx.get(h);
    return i === undefined ? "" : (row[i] ?? "");
  };
  // Una columna ausente no significa que todos los proveedores perdieron el domicilio.
  const required = ["identificacion_prov", "denominacion_social_prov", "estado_prov",
    "pais_prov", "domicilio_fiscal", "localidad_prov", "departamento_prov"];
  for (const r of required) {
    if (header.filter(h => h === r).length !== 1) throw new Error(`El CSV del RUPE debe tener una columna "${r}".`);
  }

  const out: RupeRow[] = [];
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row.length || (row.length === 1 && row[0].trim() === "")) continue;
    if (row.length !== header.length) throw new Error(`La fila ${i + 1} del CSV del RUPE tiene otra cantidad de campos.`);
    const rut = digits(col(row, "identificacion_prov"));
    if (rut.length < 8) continue;
    const denominacionSocial = (sd(col(row, "denominacion_social_prov")) ?? "");
    out.push({
      rut,
      pais: (sd(col(row, "pais_prov")) ?? ""),
      denominacionSocial,
      normalizedName: normalizeText(denominacionSocial),
      domicilioFiscal: sd(col(row, "domicilio_fiscal")),
      localidad: sd(col(row, "localidad_prov")),
      departamento: sd(col(row, "departamento_prov")),
      estado: (sd(col(row, "estado_prov")) ?? ""),
      sourceMonth,
    });
  }
  return out;
}

// Si el corte ocurre después de los encabezados, Axios lo comunica como respuesta interrumpida.
function download<T>(request: () => Promise<T>): Promise<T> {
  return withMapsRetry(async () => {
    try {
      return await request();
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ERR_BAD_RESPONSE" && error.message === "stream has been aborted") {
        throw Object.assign(new Error("Se cortó la descarga del RUPE.", { cause: error }), { code: "ECONNRESET" });
      }
      throw error;
    }
  }, RETRY);
}

// Cada CSV contiene el padrón completo. En enero el último disponible suele ser del año anterior.
async function latestSnapshot() {
  type Catalog = { success: boolean; result: { results: { resources: Resource[] }[] } };
  const { data } = await download(() => axios.get<Catalog>(SEARCH, { timeout: 30000, maxRedirects: 0, transitional }));
  const resources = data.success ? data.result.results.flatMap(dataset => dataset.resources) : [];
  const thisMonth = currentMonth();
  const latest = resources
    .filter(r => r.format === "CSV" && r.url?.startsWith(`${CATALOG}/dataset/`))
    .filter(r => /^rupe-[a-z]+-\d{4}\.csv$/i.test(path.basename(r.url)))
    .map(r => ({ ...r, month: monthFromFilename(path.basename(r.url)) }))
    .filter(r => r.month && r.month <= thisMonth)
    .sort((a, b) => b.month.localeCompare(a.month))[0];
  if (!latest) throw new Error("El catálogo de ARCE no contiene un padrón mensual del RUPE.");

  const label = path.basename(latest.url);
  const hash = latest.hash?.trim().toLowerCase();
  if (!latest.size && !hash) throw new Error(`El catálogo no informa el tamaño ni la suma de control de ${label}.`);
  console.log(`⬇️  Descarga de ${label}`);
  const bytes = await download(async () => {
    const res = await axios.get<Buffer>(latest.url, {
      responseType: "arraybuffer", timeout: 120000, maxRedirects: 0, transitional,
    });
    if (res.status !== 200 || (latest.size != null && res.data.length !== latest.size)) {
      throw Object.assign(new Error(`El tamaño de ${label} difiere del catálogo.`), { code: "ECONNRESET" });
    }
    // ARCE publica la suma MD5 del archivo en el catálogo.
    if (hash && createHash("md5").update(res.data).digest("hex") !== hash) {
      throw Object.assign(new Error(`La suma de control de ${label} difiere del catálogo.`), { code: "ECONNRESET" });
    }
    return res.data;
  });
  return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes), month: latest.month, label };
}

export async function readRupeSources(file?: string, dir?: string) {
  // --- Gather (text, month) sources ---
  const sources: Array<{ text: string; month: string; label: string }> = [];
  if (file) {
    console.log(`📄 Reading local CSV: ${file}`);
    sources.push({ text: fs.readFileSync(file, "utf8"), month: monthFromFilename(path.basename(file)), label: file });
  }
  else if (dir) {
    const files = fs.readdirSync(dir).filter((f) => /^rupe-.*\.csv$/i.test(f)).sort();
    if (!files.length) throw new Error(`No rupe-*.csv files in ${dir}`);
    for (const f of files) {
      console.log(`📄 Reading ${f}`);
      sources.push({ text: fs.readFileSync(path.join(dir, f), "utf8"), month: monthFromFilename(f), label: f });
    }
  }
  else {
    sources.push(await latestSnapshot());
  }

  if (sources.some(s => s.month > currentMonth())) throw new Error("El padrón del RUPE corresponde a un mes futuro.");
  return sources;
}

function differentFields(row: RupeRow, stored: RupeRow | Pick<IRupeRegistry, keyof RupeRow>): boolean {
  return (Object.keys(row) as (keyof RupeRow)[]).some(key => row[key] !== stored[key]);
}

/** Una corrección del mismo mes cuenta. Un padrón anterior nunca reemplaza al más reciente. */
export function needsRupeUpdate(row: RupeRow, stored: Pick<IRupeRegistry, keyof RupeRow | "geocodedAddress" | "lat" | "lng">): boolean {
  if (row.sourceMonth !== stored.sourceMonth) return row.sourceMonth > stored.sourceMonth;
  if (stored.geocodedAddress || stored.lat != null || stored.lng != null) {
    if (!stored.geocodedAddress || stored.geocodedAddress !== rupeGeocodeQuery(row)) return true;
  }
  return differentFields(row, stored);
}

/** Mongo compara con el domicilio del marcador en la misma escritura que actualiza el padrón. */
export function rupeGeocodeFields(query: string | null) {
  const same = { $eq: [{ $ifNull: ["$geocodedAddress", null] }, { $literal: query }] };
  const keep = (field: string) => query ? { $cond: [same, { $ifNull: [`$${field}`, null] }, null] } : null;
  return {
    lat: keep("lat"),
    lng: keep("lng"),
    placeId: keep("placeId"),
    geocodeConfidence: keep("geocodeConfidence"),
    geocodedAddress: keep("geocodedAddress"),
    geocodedAt: keep("geocodedAt"),
    geocodeStatus: { $cond: [same, { $ifNull: ["$geocodeStatus", "pending"] }, "pending"] },
  };
}

/** La fecha se compara otra vez al escribir. Dos importaciones pueden leer el mismo registro. */
export function rupeUpdate(row: RupeRow, loadedAt: Date) {
  const fields = { loadedAt, updatedAt: loadedAt, ...rupeGeocodeFields(rupeGeocodeQuery(row)) };
  return {
    $replaceWith: {
      $cond: [
        { $or: [
          { $gt: ["$sourceMonth", row.sourceMonth] },
          { $and: [{ $eq: ["$sourceMonth", row.sourceMonth] }, { $gt: ["$loadedAt", loadedAt] }] },
        ] },
        "$$ROOT",
        { $mergeObjects: ["$$ROOT", { $literal: row }, fields] },
      ] as const,
    },
  };
}

async function main() {
  const loadedAt = new Date();
  const dryRun = flag("dry-run");
  const file = arg("file");
  const dir = arg("dir");
  const sources = await readRupeSources(file, dir);
  // --- Parse + dedup by RUT, keeping the LATEST month per RUT ---
  const byRut = new Map<string, RupeRow>();
  const ambiguous = new Set<string>();
  let parsedRows = 0;
  for (const s of sources) {
    const month = s.month || "0000-00";
    const rows = parseFile(s.text, month);
    if (!rows.length) throw new Error(`El archivo ${s.label} del RUPE no contiene proveedores.`);
    parsedRows += rows.length;
    for (const row of rows) {
      const prev = byRut.get(row.rut);
      if (!prev || row.sourceMonth > prev.sourceMonth) {
        byRut.set(row.rut, row);
        ambiguous.delete(row.rut);
      } else if (row.sourceMonth === prev.sourceMonth && differentFields(row, prev)) {
        ambiguous.add(row.rut);
      }
    }
  }
  for (const rut of ambiguous) byRut.delete(rut);
  if (ambiguous.size) console.warn(`El RUPE repite ${ambiguous.size} identificadores con datos distintos. Se conservan sus fichas anteriores.`);
  const docs = [...byRut.values()];
  if (!docs.length) throw new Error("El padrón del RUPE no contiene proveedores.");
  const active = docs.filter((d) => d.estado.toUpperCase() === "ACTIVO").length;
  const withAddr = docs.filter((d) => rupeGeocodeQuery(d) !== null).length;
  console.log(
    `📊 El RUPE registra ${docs.length} proveedores en ${parsedRows} filas de ${sources.length} archivo(s). `
    + `${active} tienen estado ACTIVO. ${withAddr} tienen domicilio para el mapa.`,
  );
  if (dryRun) {
    console.log("🧪 --dry-run: no writes.");
    return;
  }

  // --- Upsert (pipeline update: preserve the geocode block; re-geocode only on address change) ---
  await connectToDatabase();
  // Una segunda corrida puede encontrar el mismo padrón o una carga a medias.
  const firstMonth = sources.map(s => s.month || "0000-00").sort()[0];
  const current = RupeRegistryModel.find({ sourceMonth: { $gte: firstMonth } })
    .select([...Object.keys(docs[0]), "geocodedAddress", "lat", "lng"].join(" ")).lean().cursor();
  for await (const stored of current) {
    const row = byRut.get(stored.rut);
    if (row && !needsRupeUpdate(row, stored)) byRut.delete(stored.rut);
  }
  const BATCH = 1000;
  const pendingRows = [...byRut.values()];
  let upserted = 0, modified = 0;
  for (let i = 0; i < pendingRows.length; i += BATCH) {
    const ops = pendingRows.slice(i, i + BATCH).map(row => ({
      updateOne: {
        filter: { rut: row.rut },
        update: [rupeUpdate(row, loadedAt)],
        upsert: true,
      },
    }));
    // Sólo el cambio aceptado por Mongo debe modificar updatedAt.
    const res = await RupeRegistryModel.bulkWrite(ops, { ordered: false, timestamps: false, throwOnValidationError: true });
    upserted += res.upsertedCount ?? 0;
    modified += res.modifiedCount ?? 0;
    console.log(`   …${i + ops.length}/${pendingRows.length}`);
  }
  const total = await RupeRegistryModel.countDocuments({});
  const pending = await RupeRegistryModel.countDocuments({ geocodeStatus: "pending" });
  console.log(`✅ rupe_registry suma ${upserted} proveedores y actualiza ${modified}. De ${total} proveedores, ${pending} esperan coordenadas.`);

  await disconnectFromDatabase();
}

if (require.main === module) main().catch((e) => {
  console.error("❌ load-rupe failed:", e);
  process.exit(1);
});
