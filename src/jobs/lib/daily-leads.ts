/**
 * Los ocho carriles que producen una pista para la nota diaria.
 *
 * UNA PISTA NO ES UNA NOTA. Es un sujeto medido: un organismo, un proveedor, un rubro o una
 * compra, con su número, su ventana y los ocid que lo sostienen. El trabajo elige una pista,
 * la escribe y la verifica. Acá sólo se mide.
 *
 * LA NORMA DE CADA CARRIL ESTÁ ESCRITA A MANO Y NO LA GENERA EL MODELO. Un modelo que
 * redacta también la cita legal inventa artículos que suenan bien, y una cita legal falsa en
 * una nota sobre dinero público es el peor defecto posible. Acá la norma es un dato del
 * carril; el modelo sólo escribe prosa alrededor de hechos y de una norma que ya vienen dados.
 *
 * NINGÚN CARRIL AFIRMA UN INCUMPLIMIENTO. Varios miden cosas que son perfectamente legales
 * —gastar más un mes, ganar una licitación siendo nuevo, reiterar un gasto observado—. Lo que
 * publican es la medición y la pregunta que abre, nunca el veredicto.
 *
 * COSTO. Todo carril filtra por fecha primero, para que trabaje el índice `{tag:1, date:-1}`.
 *
 * ORGANISMO. Se agrupa por id: ocho ministerios comparten «Dirección General de Secretaría». El
 * 22-08-2026 una pista les sumó $ 1.016 M como si fueran uno, y el verificador la rechazó.
 */
import { organismLabel } from "../../../shared/organism-body";
import { AnomalyModel } from "../../../shared/models/anomaly";
import { CallBiddersModel } from "../../../shared/models/call_bidders";
import { mongoose } from "../../../shared/connection/database";
import { ReleaseModel } from "../../../shared/models/release";
import { FX_SCALE, UNWOUND_ITEM_UYU } from "../../../shared/utils/award-amounts";
import { supplierIdSpellings, supplierKeyExpr } from "../../../shared/utils/supplier-id";
import { UNEXPLAINED_PRICE } from "../../../shared/utils/unexplained";
import { withCurrentAmounts } from "./reiterated-amounts";
import type { DailyLane, IDailyFact, IDailyQuery } from "../../../shared/types/daily-investigation";

/**
 * `reiteracion_docs` se lee por acceso directo a la colección, sin modelo.
 *
 * POR QUÉ SIGUE ASÍ despues de que el modelo llegó a `master`. El acceso directo no obliga a
 * este trabajo a conocer el esquema del otro carril, y el carril se salta solo cuando la
 * colección no existe todavía. Eso hace que una instalación nueva —sin el trabajo de
 * reiteraciones corrido— arranque igual, en vez de fallar al importar.
 */
async function rawCollection(name: string): Promise<import("mongodb").Collection | null> {
  const db = mongoose.connection.db;
  if (!db) return null;
  const found = await db.listCollections({ name }).toArray();
  return found.length ? db.collection(name) : null;
}

/** El techo de plausibilidad del repo. Arriba de esto el monto es un artefacto de carga. */
const MAX_PLAUSIBLE_UYU = Number(process.env.ANALYTICS_MAX_RELEASE_UYU || 50_000_000_000);
const DAY_MS = 24 * 60 * 60 * 1000;

export interface Lead {
  lane: DailyLane;
  /** Identifica al SUJETO. Es la clave de deduplicación. */
  subjectKey: string;
  subjectLabel: string;
  /** El rubro del catálogo que se midió. El título tiene que nombrarlo. */
  category?: string | undefined;
  /** Para ordenar candidatas. Mayor primero. */
  score: number;
  amountUyu: number;
  contractCount: number;
  periodFrom: Date;
  periodTo: Date;
  facts: IDailyFact[];
  query: IDailyQuery;
  ocids: string[];
  /** La norma que el hecho pondría en juego. Escrita a mano por carril. */
  norm: string;
  normCite: string;
  /**
   * El organismo cuyo nombre se puede buscar en prensa, o null.
   *
   * NUNCA UN PROVEEDOR. shared/news-search.ts lo midió: buscar prensa por empresa devuelve
   * choques de motos en Cuba para «MOTOCICLO» y tokens cripto para «TA TA». Atribuirle eso a
   * una importadora uruguaya sería fabricar la asociación.
   */
  pressOrganism: string | null;
  reproduce: string;
}

/**
 * El método y el título del llamado, buscados en la etapa que los tiene.
 *
 * VERIFICADO SOBRE EL CORPUS (2026-08-17): los releases con `tag:'award'` traen
 * `tender: null` ENTERO. Ni `procurementMethodDetails` ni `procurementMethod` ni el título.
 * Los 45.696 awards de 2026 tienen cero. Los 15.754 `tender` los tienen todos.
 *
 * Dos carriles de este archivo devolvían cero pistas por preguntarle el método a la
 * adjudicación. El método hay que buscarlo en la etapa `tender` del MISMO ocid.
 */
async function tenderStageOf(ocid: string): Promise<{ method: string; title: string } | null> {
  const doc = await ReleaseModel.findOne(
    { ocid, "tender.procurementMethodDetails": { $nin: [null, ""] } },
    { "tender.procurementMethodDetails": 1, "tender.title": 1 },
  ).sort({ date: -1 }).lean() as { tender?: { procurementMethodDetails?: string; title?: string } } | null;
  if (!doc?.tender?.procurementMethodDetails) return null;
  return { method: doc.tender.procurementMethodDetails, title: doc.tender.title ?? "" };
}

/**
 * Un decimal en español rioplatense: coma, no punto.
 *
 * Los hechos medidos se muestran tal cual en la página, así que un «57.4×» acá sale publicado
 * con la convención inglesa. El verificador sólo mira la prosa del modelo; estas cadenas las
 * arma este archivo y son responsabilidad suya.
 */
function dec(x: number, digits = 1): string {
  return x.toFixed(digits).replace(".", ",");
}

/** Lo que identifica al organismo en un `$group`. */
const ORGANISM_KEY = { $ifNull: ["$buyer.id", "$buyer.name"] };

/** El filtro del explorador que muestra las mismas compras que la pista. */
function organismQuery(id: string | null, name: string): { buyerIds: string[] } | { buyers: string[] } {
  return id ? { buyerIds: [id] } : { buyers: [name] };
}

function money(uyu: number): string {
  if (uyu >= 1e9) return `$ ${dec(uyu / 1e9)} mil millones`;
  if (uyu >= 1e6) return `$ ${dec(uyu / 1e6)} millones`;
  return `$ ${Math.round(uyu).toLocaleString("es-UY")}`;
}

function pct(x: number): string {
  return `${dec(x * 100)}%`;
}

/** De dónde sale el monto de una empresa o de un artículo dentro de una compra compartida. */
const PROVENANCE_OWN = "precio por cantidad de sus renglones (awards.items), en la proporción que ocupan dentro de amount.primaryAmount";

function slugSubject(...parts: (string | number | null | undefined)[]): string {
  return parts
    .filter(p => p !== null && p !== undefined && p !== "")
    .join(":")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9:]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120);
}

/**
 * La clave de UNA empresa, no de una de sus grafías.
 *
 * El corpus guarda el mismo RUT de varias formas («R/214535370019», «214535370019»). Agrupar
 * por el id crudo parte una empresa en varias, y cada pedazo subcuenta. Los dígitos son lo
 * único estable. Es la misma función que usa build-derived-casos.
 */
function claveProveedor(supplierId: string, name: string): string {
  const digits = String(supplierId ?? "").replace(/\D/g, "");
  if (digits.length >= 8) return `rut:${digits}`;
  return `name:${String(name ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "")}`;
}

// ── Carril 1 · el mes de un organismo contra su propia mediana ───────────────

/**
 * NO MIDE UN INCUMPLIMIENTO. Un organismo puede gastar diez veces su mediana en un mes por
 * razones enteramente normales: una obra, una compra anual, una emergencia. Lo que publica la
 * nota es el salto y la pregunta de qué lo explica.
 */
const NORM_PICO = {
  norm: "Ninguna norma se incumple por concentrar gasto en un mes. Lo que el salto abre es una "
    + "pregunta sobre el procedimiento elegido: el monto de la contratación es lo que determina "
    + "qué procedimiento corresponde, y un mes atípico suele contener la compra más grande del año.",
  normCite: "TOCAF, artículo 33 — define qué procedimiento de contratación corresponde según el monto.",
};

export async function leadsPicoOrganismo(now: Date): Promise<Lead[]> {
  const windowEnd = now;
  const windowStart = new Date(now.getTime() - 30 * DAY_MS);
  const baselineStart = new Date(now.getTime() - 730 * DAY_MS);

  const rows = await ReleaseModel.aggregate<{
    _id: string;
    buyerId: string | null;
    buyerName: string;
    recent: number;
    recentCount: number;
    monthly: number[];
    ocids: string[];
  }>([
    {
      $match: {
        tag: "award",
        date: { $gte: baselineStart, $lt: windowEnd },
        "amount.hasAmounts": true,
        "amount.primaryAmount": { $gt: 0, $lte: MAX_PLAUSIBLE_UYU },
        "buyer.name": { $nin: [null, ""] },
      },
    },
    // Un ocid puede publicar más de un award. El último registro representa la compra.
    { $sort: { date: -1, _id: -1 } },
    { $group: { _id: "$ocid", doc: { $first: "$$ROOT" } } },
    { $replaceWith: "$doc" },
    {
      $group: {
        _id: { buyer: ORGANISM_KEY, month: { $dateToString: { format: "%Y-%m", date: "$date", timezone: "America/Montevideo" } } },
        buyerId: { $first: "$buyer.id" },
        buyerName: { $first: "$buyer.name" },
        previous: { $sum: { $cond: [{ $lt: ["$date", windowStart] }, "$amount.primaryAmount", 0] } },
        // La ventana cae en dos meses calendario. Sumar los dos enteros publicaba hasta el doble como
        // «los últimos 30 días».
        recent: { $sum: { $cond: [{ $gte: ["$date", windowStart] }, "$amount.primaryAmount", 0] } },
        recentOcids: {
          $push: { $cond: [{ $gte: ["$date", windowStart] }, { ocid: "$ocid", amount: "$amount.primaryAmount" }, "$$REMOVE"] },
        },
      },
    },
    {
      $group: {
        _id: "$_id.buyer",
        buyerId: { $first: "$buyerId" },
        buyerName: { $first: "$buyerName" },
        monthly: { $push: { $cond: [{ $gt: ["$previous", 0] }, "$previous", "$$REMOVE"] } },
        recent: { $sum: "$recent" },
        recentCount: { $sum: { $size: "$recentOcids" } },
        ocids: { $push: "$recentOcids" },
      },
    },
    { $match: { recent: { $gte: 5_000_000 }, "monthly.12": { $exists: true } } },
    { $limit: 400 },
  ]).allowDiskUse(true);

  const out: Lead[] = [];
  for (const row of rows) {
    const months = [...row.monthly].sort((a, b) => a - b);
    if (months.length < 13) continue;
    const median = months[Math.floor(months.length / 2)] ?? 0;
    if (median <= 0) continue;
    const ratio = row.recent / median;
    if (ratio < 4) continue;

    const flat = (row.ocids as unknown as Array<Array<{ ocid: string; amount: number }>>)
      .flat()
      .sort((a, b) => b.amount - a.amount);
    const topOcids = flat.slice(0, 12).map(o => o.ocid);
    const organism = organismLabel(row.buyerId, row.buyerName);

    out.push({
      lane: "pico-organismo",
      subjectKey: slugSubject("organismo", organism),
      subjectLabel: organism,
      score: Math.min(ratio, 60) * Math.log10(Math.max(row.recent, 10)),
      amountUyu: row.recent,
      contractCount: row.recentCount,
      periodFrom: windowStart,
      periodTo: windowEnd,
      facts: [
        { label: "Adjudicado en los últimos 30 días", value: money(row.recent), raw: Math.round(row.recent), provenance: "releases.amount.primaryAmount, tag award, un registro por ocid" },
        { label: "Mediana mensual de los 24 meses previos", value: money(median), raw: Math.round(median), provenance: `mediana de ${months.length} meses con gasto del mismo organismo` },
        { label: "Veces la mediana", value: `${dec(ratio)}×`, raw: Number(ratio.toFixed(1)), provenance: "cociente entre las dos filas anteriores" },
        { label: "Adjudicaciones en la ventana", value: String(row.recentCount), raw: row.recentCount, provenance: "cantidad de ocid distintos con award en los últimos 30 días" },
      ],
      query: { ...organismQuery(row.buyerId, row.buyerName), yearFrom: windowStart.getUTCFullYear(), yearTo: windowEnd.getUTCFullYear() },
      ocids: topOcids,
      ...NORM_PICO,
      pressOrganism: organism,
      reproduce: `npx tsx src/jobs/daily-investigation.ts --lane=pico-organismo --dry-run`,
    });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 25);
}

// ── Carril 2 · proveedor que entra grande ────────────────────────────────────

const NORM_NUEVO = {
  norm: "Ganar la primera adjudicación no es irregular y no requiere antecedentes: el registro "
    + "único de proveedores habilita a cualquier empresa inscripta. Lo que la medición abre es "
    + "una pregunta sobre el procedimiento por el que se eligió, no sobre la empresa.",
  normCite: "TOCAF, artículo 33 — define qué procedimiento corresponde según el monto de la contratación.",
};

export async function leadsProveedorNuevo(now: Date): Promise<Lead[]> {
  const windowStart = new Date(now.getTime() - 45 * DAY_MS);

  const recent = await ReleaseModel.aggregate<{
    _id: string;
    name: string;
    supplierId: string;
    total: number;
    n: number;
    ocids: string[];
    buyers: string[];
    firstDate: Date;
  }>([
    {
      $match: {
        tag: "award",
        date: { $gte: windowStart, $lte: now },
        "amount.hasAmounts": true,
        "amount.primaryAmount": { $gt: 3_000_000, $lte: MAX_PLAUSIBLE_UYU },
      },
    },
    { $sort: { date: -1, _id: -1 } },
    { $group: { _id: "$ocid", doc: { $first: "$$ROOT" } } },
    { $replaceWith: "$doc" },
    { $addFields: { _fx: FX_SCALE } },
    { $unwind: "$awards" },
    { $unwind: "$awards.suppliers" },
    { $match: { "awards.suppliers.id": { $nin: [null, ""] } } },
    { $unwind: "$awards.items" },
    {
      $group: {
        _id: supplierKeyExpr("$awards.suppliers.id"),
        supplierId: { $first: "$awards.suppliers.id" },
        name: { $first: "$awards.suppliers.name" },
        total: { $sum: UNWOUND_ITEM_UYU },
        ocids: { $addToSet: "$ocid" },
        buyers: { $addToSet: "$buyer.name" },
        firstDate: { $min: "$date" },
      },
    },
    { $match: { total: { $gte: 5_000_000 } } },
    { $sort: { total: -1 } },
    { $limit: 120 },
    { $addFields: { n: { $size: "$ocids" } } },
  ]).allowDiskUse(true);

  const out: Lead[] = [];
  for (const row of recent) {
    // ¿Existía antes de la ventana? Usa el índice {awards.suppliers.id:1, date:-1}. Busca las grafías
    // de 2024 y de 2025: con una sola, una empresa con 69 registros salió como «nueva».
    const spellings = { $in: supplierIdSpellings(row.supplierId) };
    const before = await ReleaseModel.countDocuments({
      "awards.suppliers.id": spellings,
      date: { $lt: windowStart },
    }).limit(1);
    if (before > 0) continue;

    const priorAny = await ReleaseModel.countDocuments({ "awards.suppliers.id": spellings }).limit(200);

    out.push({
      lane: "proveedor-nuevo",
      subjectKey: slugSubject("proveedor", claveProveedor(row.supplierId, row.name)),
      subjectLabel: row.name,
      score: Math.log10(Math.max(row.total, 10)) * 12,
      amountUyu: row.total,
      contractCount: row.n,
      periodFrom: windowStart,
      periodTo: now,
      facts: [
        { label: "Adjudicado a la empresa en su primera aparición", value: money(row.total), raw: Math.round(row.total), provenance: PROVENANCE_OWN },
        { label: "Adjudicaciones", value: String(row.n), raw: row.n, provenance: "ocid distintos con award a esta empresa" },
        { label: "Registros previos de la empresa en el corpus", value: String(Math.max(priorAny - row.n, 0)), raw: Math.max(priorAny - row.n, 0), provenance: "conteo sobre awards.suppliers.id anterior a la ventana" },
        { label: "Organismos que le compraron", value: String(row.buyers.filter(Boolean).length), raw: row.buyers.filter(Boolean).length, provenance: "buyer.name distintos en la ventana" },
      ],
      query: { supplierIds: [row.supplierId] },
      ocids: row.ocids.slice(0, 12),
      ...NORM_NUEVO,
      // Prensa por proveedor está PROHIBIDA (ver el comentario del tipo Lead). Se busca por
      // el organismo comprador, que sí produce señal.
      pressOrganism: row.buyers.filter(Boolean)[0] ?? null,
      reproduce: `npx tsx src/jobs/daily-investigation.ts --lane=proveedor-nuevo --dry-run`,
    });
    if (out.length >= 20) break;
  }
  return out.sort((a, b) => b.score - a.score);
}

// ── Carril 3 · un proveedor concentra un rubro ───────────────────────────────

const NORM_CONCENTRACION = {
  norm: "Concentrar un rubro no es por sí solo una infracción: puede reflejar un mercado con un "
    + "solo proveedor capaz. La ley de defensa de la competencia sí prohíbe acordar o coordinar "
    + "ofertas entre competidores, y esa es una conducta distinta que esta medición no observa.",
  normCite: "Ley 18.159, artículo 4º BIS, numeral 4 — incorporado por la Ley 19.833 de 2019. Lo investiga la Comisión de Promoción y Defensa de la Competencia.",
};

/** Lo que tiene que haber vendido la mayor empresa del rubro para que la concentración importe. */
const MIN_TOP_SUPPLIER_UYU = 8_000_000;

export async function leadsConcentracionRubro(now: Date): Promise<Lead[]> {
  const year = Number(new Intl.DateTimeFormat("en", { timeZone: "America/Montevideo", year: "numeric" }).format(now));
  // `date` es la hora de Uruguay sin zona: el año empieza a las 00:00 de ese reloj.
  const from = new Date(Date.UTC(year, 0, 1));

  const rows = await ReleaseModel.aggregate<{
    _id: { code: string; supplier: string };
    codeDesc: string;
    supplierName: string;
    supplierTotal: number;
    n: number;
    ocids: string[];
  }>([
    {
      $match: {
        tag: "award",
        date: { $gte: from, $lte: now },
        "amount.hasAmounts": true,
        "amount.primaryAmount": { $gt: 0, $lte: MAX_PLAUSIBLE_UYU },
      },
    },
    { $sort: { date: -1, _id: -1 } },
    { $group: { _id: "$ocid", doc: { $first: "$$ROOT" } } },
    { $replaceWith: "$doc" },
    { $addFields: { _fx: FX_SCALE } },
    { $unwind: "$awards" },
    { $unwind: "$awards.items" },
    { $match: { "awards.items.classification.id": { $nin: [null, ""] } } },
    { $unwind: "$awards.suppliers" },
    {
      $group: {
        _id: { code: "$awards.items.classification.id", supplier: "$awards.suppliers.id", ocid: "$ocid" },
        codeDesc: { $first: "$awards.items.classification.description" },
        supplierName: { $first: "$awards.suppliers.name" },
        amount: { $sum: UNWOUND_ITEM_UYU },
      },
    },
    {
      $group: {
        _id: { code: "$_id.code", supplier: "$_id.supplier" },
        codeDesc: { $first: "$codeDesc" },
        supplierName: { $first: "$supplierName" },
        supplierTotal: { $sum: "$amount" },
        largest: { $max: "$amount" },
        ocids: { $push: "$_id.ocid" },
      },
    },
    { $addFields: { n: { $size: "$ocids" } } },
    {
      $group: {
        _id: "$_id.code",
        codeDesc: { $first: "$codeDesc" },
        codeTotal: { $sum: "$supplierTotal" },
        suppliers: { $push: { name: "$supplierName", id: "$_id.supplier", total: "$supplierTotal", largest: "$largest", n: "$n", ocids: "$ocids" } },
      },
    },
    // El piso va sobre el rubro. Sobre cada empresa dejaba afuera a las chicas, y la participación de
    // la mayor salía exagerada.
    { $match: { "suppliers.2": { $exists: true }, codeTotal: { $gte: MIN_TOP_SUPPLIER_UYU, $lte: MAX_PLAUSIBLE_UYU } } },
  ]).allowDiskUse(true);

  const out: Lead[] = [];
  for (const row of rows as unknown as Array<{ _id: string; codeDesc: string; codeTotal: number; suppliers: Array<{ name: string; id: string; total: number; largest: number; n: number; ocids: string[] }> }>) {
    const sorted = [...row.suppliers].sort((a, b) => b.total - a.total);
    const top = sorted[0];
    if (!top || top.total < MIN_TOP_SUPPLIER_UYU) continue;
    const share = top.total / row.codeTotal;
    if (share < 0.8) continue;
    // Una sola compra con la cantidad mal cargada arma sola un rubro «concentrado»: en 2026, $ 5.500
    // millones de tramadol. Si una pesa más de la mitad, la medición habla de esa compra.
    if (top.largest > top.total / 2) continue;

    out.push({
      lane: "concentracion-rubro",
      subjectKey: slugSubject("rubro", row._id, claveProveedor(top.id, top.name)),
      subjectLabel: `${row.codeDesc ?? row._id} · ${top.name}`,
      category: row.codeDesc,
      score: share * Math.log10(Math.max(row.codeTotal, 10)) * 14,
      amountUyu: top.total,
      contractCount: top.n,
      periodFrom: from,
      periodTo: now,
      facts: [
        { label: `Adjudicado a ${top.name} en el rubro, ${year}`, value: money(top.total), raw: Math.round(top.total), provenance: PROVENANCE_OWN },
        { label: "Total del rubro en el año", value: money(row.codeTotal), raw: Math.round(row.codeTotal), provenance: "los renglones del mismo código, de todas las empresas" },
        { label: "Participación de la empresa", value: pct(share), raw: Number((share * 100).toFixed(1)), provenance: "cociente entre las dos filas anteriores" },
        { label: "Empresas que vendieron el rubro", value: String(sorted.length), raw: sorted.length, provenance: "proveedores distintos con adjudicación en el código" },
        { label: "Código de catálogo", value: String(row._id), provenance: "awards.items.classification.id (catálogo SICE)" },
      ],
      query: { categoryId: [String(row._id)], yearFrom: year, yearTo: year },
      ocids: top.ocids.slice(0, 12),
      ...NORM_CONCENTRACION,
      pressOrganism: null,
      reproduce: `npx tsx src/jobs/daily-investigation.ts --lane=concentracion-rubro --dry-run`,
    });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 25);
}

// ── Carril 4 · alerta de precio que la revisión automática no pudo explicar ──

const NORM_ANOMALIA = {
  norm: "Una alerta estadística no prueba irregularidad y no basta para afirmar sobrepago: el "
    + "precio unitario puede diferir por unidad de medida, por calidad o por plazo de entrega. "
    + "Lo que la medición señala es un precio fuera del rango histórico del mismo artículo.",
  normCite: "TOCAF, artículo 33 — define qué procedimiento corresponde según el monto. La razonabilidad del precio la evalúa el ordenador del gasto.",
};

export async function leadsAnomaliaSinExplicar(now: Date): Promise<Lead[]> {
  const since = new Date(now.getTime() - 30 * DAY_MS);
  const rows = await AnomalyModel.find({
    ...UNEXPLAINED_PRICE,
    firstDetectedAt: { $gte: since },
    severityRank: { $gte: 3 },
  })
    .sort({ severityRank: -1, firstDetectedAt: -1 })
    .limit(60)
    .lean();

  const out: Lead[] = [];
  for (const a of rows as unknown as Array<Record<string, any>>) {
    const supplierName = a.metadata?.supplierName ?? null;
    const buyerName = a.metadata?.buyerName ?? null;
    const item = a.metadata?.itemDescription ?? a.description ?? "artículo sin descripción";
    const release = await ReleaseModel.findOne({ id: a.releaseId }, { ocid: 1, "buyer.name": 1 }).lean() as { ocid?: string; buyer?: { name?: string } } | null;
    const ocid = release?.ocid;
    if (!ocid) continue;

    out.push({
      lane: "anomalia-sin-explicar",
      subjectKey: slugSubject("anomalia", ocid),
      subjectLabel: `${item}${supplierName ? ` · ${supplierName}` : ""}`,
      score: (a.severityRank ?? 0) * 10 + Math.min(Number(a.metadata?.zScore ?? 0), 20),
      amountUyu: Number(a.detectedValue ?? 0),
      contractCount: 1,
      periodFrom: since,
      periodTo: now,
      facts: [
        { label: "Precio unitario detectado", value: money(Number(a.detectedValue ?? 0)), raw: Number(a.detectedValue ?? 0), provenance: "anomalies.detectedValue" },
        { label: "Rango esperado del mismo artículo", value: `${money(Number(a.expectedRange?.min ?? 0))} – ${money(Number(a.expectedRange?.max ?? 0))}`, provenance: "anomalies.expectedRange, construido sobre item_price_baselines" },
        { label: "Severidad", value: String(a.severity ?? ""), raw: a.severityRank ?? 0, provenance: "anomalies.severity / severityRank" },
        { label: "Revisión automática", value: "no pudo explicarlo", provenance: "anomalies.aiVerdict.explainable = 'no'" },
      ],
      query: { ocids: [ocid], allStages: true },
      ocids: [ocid],
      ...NORM_ANOMALIA,
      pressOrganism: buyerName ?? release?.buyer?.name ?? null,
      reproduce: `npx tsx src/jobs/daily-investigation.ts --lane=anomalia-sin-explicar --dry-run`,
    });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 20);
}

// ── Carril 5 · licitación con una sola oferta ────────────────────────────────

const NORM_UNICO = {
  norm: "Ninguna norma se incumple por recibir una sola oferta. Es el primero de los indicadores "
    + "de riesgo que usan los organismos de control en el mundo, y lo que abre es una pregunta "
    + "sobre el pliego y el plazo, no un expediente.",
  normCite: "TOCAF, artículo 33 — define cuándo corresponde cada procedimiento de contratación.",
};

export async function leadsOferenteUnico(now: Date): Promise<Lead[]> {
  const since = new Date(now.getTime() - 60 * DAY_MS);
  // MEDIDO: limitar a los 200 sondeos más nuevos devolvía CERO pistas. La cola reciente de
  // call_bidders es casi toda Compra Directa, y este carril sólo mira los procedimientos que
  // existen para producir competencia. Hay que recorrer bastante más para juntar veinte.
  const rows = await CallBiddersModel.find({ found: true, count: 1, probedAt: { $gte: since } })
    .sort({ probedAt: -1 })
    .limit(900)
    .lean() as unknown as Array<Record<string, any>>;

  const out: Lead[] = [];
  for (const cb of rows) {
    // El método vive en la etapa `tender`; el monto, en la `award`. Hay que leer las dos.
    const stage = await tenderStageOf(cb.ocid);
    if (!stage) continue;
    // Sólo los procedimientos que EXISTEN para producir competencia. Una compra directa con
    // un solo oferente no dice nada: es su forma normal.
    if (!/licitaci|concurso/i.test(stage.method)) continue;

    const release = await ReleaseModel.findOne(
      { ocid: cb.ocid, tag: "award", "amount.hasAmounts": true },
      { ocid: 1, "buyer.name": 1, "amount.primaryAmount": 1, date: 1 },
    ).sort({ date: -1 }).lean() as Record<string, any> | null;
    if (!release) continue;

    const method = stage.method;
    const amount = Number(release.amount?.primaryAmount ?? 0);
    if (!(amount > 1_000_000) || amount > MAX_PLAUSIBLE_UYU) continue;

    out.push({
      lane: "oferente-unico",
      subjectKey: slugSubject("oferente-unico", cb.ocid),
      subjectLabel: stage.title || String(cb.ocid),
      score: Math.log10(Math.max(amount, 10)) * 11,
      amountUyu: amount,
      contractCount: 1,
      periodFrom: since,
      periodTo: now,
      facts: [
        { label: "Procedimiento", value: String(method), provenance: "releases.tender.procurementMethodDetails" },
        { label: "Ofertas publicadas", value: "1", raw: 1, provenance: "call_bidders.count, leído del bloque «Proveedores participantes» de la ficha oficial" },
        { label: "Monto adjudicado", value: money(amount), raw: Math.round(amount), provenance: "releases.amount.primaryAmount" },
        { label: "Organismo", value: organismLabel(release.buyer?.id, release.buyer?.name) || "sin dato", provenance: "releases.buyer.name" },
      ],
      query: { ocids: [cb.ocid], allStages: true },
      ocids: [cb.ocid],
      ...NORM_UNICO,
      pressOrganism: organismLabel(release.buyer?.id, release.buyer?.name) || null,
      reproduce: `npx tsx src/jobs/daily-investigation.ts --lane=oferente-unico --dry-run`,
    });
    if (out.length >= 20) break;
  }
  return out.sort((a, b) => b.score - a.score);
}

// ── Carril 6 · el precio de un artículo salta de un año al otro ──────────────

const NORM_SALTO = {
  norm: "Ninguna norma fija el precio de un artículo, y un salto interanual puede reflejar "
    + "inflación, tipo de cambio o un producto distinto bajo el mismo código. La medición compara "
    + "cada empresa consigo misma, en la misma unidad y la misma moneda, nada más.",
  normCite: "TOCAF, artículo 33 — la razonabilidad del precio la evalúa el ordenador del gasto en cada contratación.",
};

/** Un precio de una empresa en los dos años, con la misma unidad y la misma moneda. */
export interface PricePair { before: number[]; after: number[] }

/** Menos empresas que esto describen a esas empresas y no al artículo. */
const MIN_PAIRS = 8;
const MIN_JUMP = 1.5;
/** «Unidad» puede ser una punta o una caja de 96. Un salto mayor es un cambio de envase. */
const MAX_JUMP = 5;
const MIN_RISING_SHARE = 0.75;
/** Si la mitad central de los cambios se dispersa más que esto, no hay UN cambio que informar. */
const MAX_SPREAD = 3;

const quantile = (sorted: number[], q: number): number => {
  const at = (sorted.length - 1) * q;
  const low = Math.floor(at);
  return sorted[low]! + (sorted[Math.min(low + 1, sorted.length - 1)]! - sorted[low]!) * (at - low);
};
const ascending = (xs: number[]): number[] => [...xs].sort((a, b) => a - b);

/**
 * Cuánto cambió el precio de un artículo, o `null` si los datos no permiten decirlo.
 *
 * Hasta el 24-12-2026 el carril comparaba la mediana de todos los renglones de un año con la del otro.
 * Mezclaba horas con meses y pesos con dólares: publicó que la guardia de seguridad subió 602 veces,
 * y la hora había pasado de $ 371 a $ 399. Con cada empresa comparada consigo misma, el cambio mediano
 * de los 1.660 artículos medibles es de 0,8 %.
 */
export function matchedPriceJump(pairs: PricePair[]): { ratio: number; pairs: number; rising: number } | null {
  if (pairs.length < MIN_PAIRS) return null;
  const ratios = ascending(pairs.map((p) => quantile(ascending(p.after), 0.5) / quantile(ascending(p.before), 0.5)));
  const ratio = quantile(ratios, 0.5);
  const rising = ratios.filter((r) => r > 1.1).length;
  if (ratio < MIN_JUMP || ratio > MAX_JUMP || rising / ratios.length < MIN_RISING_SHARE) return null;
  if (quantile(ratios, 0.75) / quantile(ratios, 0.25) > MAX_SPREAD) return null;
  return { ratio, pairs: ratios.length, rising };
}

export async function leadsSaltoPrecio(now: Date): Promise<Lead[]> {
  const year = Number(new Intl.DateTimeFormat("en", { timeZone: "America/Montevideo", year: "numeric" }).format(now));
  const prev = year - 1;
  const pricesOf = (y: number) => ({ $push: { $cond: [{ $eq: ["$sourceYear", y] }, "$awards.items.unit.value.amount", "$$REMOVE"] } });

  const rows = await ReleaseModel.aggregate<{ _id: string; desc: string; pairs: PricePair[]; ocids: string[][] }>([
    {
      $match: {
        tag: "award",
        sourceYear: { $in: [prev, year] },
        "amount.primaryAmount": { $gt: 0, $lte: MAX_PLAUSIBLE_UYU },
      },
    },
    { $project: { sourceYear: 1, ocid: 1, "awards.suppliers.id": 1, "awards.items": 1 } },
    { $unwind: "$awards" },
    { $unwind: "$awards.items" },
    {
      $match: {
        "awards.items.classification.id": { $nin: [null, "", "0"] },
        "awards.items.unit.name": { $nin: [null, "", "-----"] },
        "awards.items.unit.value.amount": { $gt: 0 },
        "awards.items.unit.value.currency": { $type: "string" },
      },
    },
    {
      $group: {
        _id: {
          code: "$awards.items.classification.id",
          // El feed escribe el mismo RUT como `R/…` y como `R…`.
          supplier: supplierKeyExpr({ $arrayElemAt: ["$awards.suppliers.id", 0] }),
          unit: "$awards.items.unit.name",
          currency: "$awards.items.unit.value.currency",
        },
        desc: { $first: "$awards.items.classification.description" },
        before: pricesOf(prev),
        after: pricesOf(year),
        ocids: { $addToSet: { $cond: [{ $eq: ["$sourceYear", year] }, "$ocid", "$$REMOVE"] } },
      },
    },
    { $match: { "before.0": { $exists: true }, "after.0": { $exists: true } } },
    {
      $group: {
        _id: "$_id.code",
        desc: { $first: "$desc" },
        pairs: { $push: { before: "$before", after: "$after" } },
        ocids: { $push: { $slice: ["$ocids", 2] } },
      },
    },
    { $match: { [`pairs.${MIN_PAIRS - 1}`]: { $exists: true } } },
  ]).allowDiskUse(true);

  const out: Lead[] = [];
  for (const row of rows) {
    const jump = matchedPriceJump(row.pairs);
    if (!jump) continue;
    const contractCount = row.pairs.reduce((n, p) => n + p.after.length, 0);

    out.push({
      lane: "salto-precio",
      subjectKey: slugSubject("precio", row._id, String(year)),
      subjectLabel: row.desc ?? String(row._id),
      category: row.desc,
      score: jump.ratio * Math.log10(jump.pairs) * 20,
      // El hecho es un cambio de precio. Un monto al lado se leería como su costo.
      amountUyu: 0,
      contractCount,
      periodFrom: new Date(Date.UTC(prev, 0, 1)),
      periodTo: now,
      facts: [
        { label: `Cambio mediano del precio unitario, ${prev} a ${year}`, value: `${dec(jump.ratio)}×`, raw: Number(jump.ratio.toFixed(1)), provenance: "mediana del cambio de cada empresa, comparada consigo misma en la misma unidad y la misma moneda" },
        { label: "Empresas comparadas", value: String(jump.pairs), raw: jump.pairs, provenance: "vendieron el artículo en los dos años, con la misma unidad y la misma moneda" },
        { label: "Empresas que subieron más de 10 %", value: String(jump.rising), raw: jump.rising, provenance: "de las comparadas" },
        { label: "Código de catálogo", value: String(row._id), provenance: "awards.items.classification.id (catálogo SICE)" },
      ],
      query: { categoryId: [String(row._id)], yearFrom: prev, yearTo: year },
      ocids: [...new Set(row.ocids.flat())].slice(0, 12),
      ...NORM_SALTO,
      pressOrganism: null,
      reproduce: `npx tsx src/jobs/daily-investigation.ts --lane=salto-precio --dry-run`,
    });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 25);
}

// ── Carril 7 · el Tribunal de Cuentas observó y el organismo autorizó igual ──────

const NORM_REITERACION = {
  norm: "Reiterar un gasto observado es un acto previsto por la ley: el ordenador puede "
    + "disponerlo bajo su responsabilidad. Observado no quiere decir ilegal. Lo que la medición "
    + "muestra es que el control previo se pronunció en contra y el gasto se ejecutó igual.",
  normCite: "TOCAF, artículo 114 — habilita al ordenador a reiterar el gasto observado bajo su responsabilidad.",
};

export async function leadsReiteracionNueva(now: Date): Promise<Lead[]> {
  const since = new Date(now.getTime() - 45 * DAY_MS);
  const col = await rawCollection("reiteracion_docs");
  if (!col) return [];
  const rows = await col.find({
    observed: true,
    fetchedAt: { $gte: since },
  }).toArray() as unknown as Array<Record<string, any> & { ocid: string; primaryAmount: number | null }>;
  // `fetchedAt` dice cuándo se leyó el documento, y la cola puede traer compras de hace un año.
  const current = (await withCurrentAmounts(rows))
    .filter((r) => Number(r.primaryAmount) > 2_000_000 && r.awardedAt !== null && r.awardedAt >= since);

  return current.map((r): Lead => ({
    lane: "reiteracion-nueva",
    subjectKey: slugSubject("reiteracion", r.ocid),
    subjectLabel: `${r.buyerName ?? "organismo sin dato"} · ${(r.supplierNames ?? [])[0] ?? "proveedor sin dato"}`,
    score: Math.log10(Math.max(Number(r.primaryAmount ?? 0), 10)) * 13,
    amountUyu: Number(r.primaryAmount ?? 0),
    contractCount: 1,
    periodFrom: since,
    periodTo: now,
    facts: [
      { label: "Monto de la compra reiterada", value: money(Number(r.primaryAmount ?? 0)), raw: Math.round(Number(r.primaryAmount ?? 0)), provenance: "releases.amount.primaryAmount" },
      { label: "Organismo", value: String(r.buyerName ?? "sin dato"), provenance: "reiteracion_docs.buyerName" },
      { label: "Resolución", value: String(r.resolutionNumber ?? "sin número en el documento"), provenance: "reiteracion_docs.resolutionNumber, leído del documento oficial" },
      ...(r.reason ? [{ label: "Motivo declarado", value: String(r.reason).slice(0, 220), provenance: "reiteracion_docs.reason, texto del documento" }] : []),
    ],
    query: { ocids: [r.ocid], allStages: true },
    ocids: [r.ocid],
    ...NORM_REITERACION,
    pressOrganism: r.buyerName ?? null,
    reproduce: `npx tsx src/jobs/daily-investigation.ts --lane=reiteracion-nueva --dry-run`,
  })).sort((a, b) => b.score - a.score).slice(0, 20);
}

// ── Carril 8 · la misma compra directa, una y otra vez ───────────────────────

const NORM_DIRECTA = {
  norm: "Repetir compras directas al mismo proveedor por el mismo artículo es legal mientras "
    + "cada una respete su procedimiento. La medición cuenta repeticiones dentro de un año; no "
    + "establece que se haya fraccionado una contratación para eludir un procedimiento mayor, "
    + "que es una conducta distinta y requiere ver el expediente.",
  normCite: "TOCAF, artículo 33 — el monto de la contratación determina el procedimiento aplicable.",
};

export async function leadsDirectaRepetida(now: Date): Promise<Lead[]> {
  const year = Number(new Intl.DateTimeFormat("en", { timeZone: "America/Montevideo", year: "numeric" }).format(now));

  const rows = await ReleaseModel.aggregate<{
    _id: { buyer: string; supplier: string; code: string };
    buyerId: string | null;
    buyerName: string;
    supplierName: string;
    codeDesc: string;
    n: number;
    total: number;
    ocids: string[];
  }>([
    // El método NO se filtra acá: la etapa `award` trae `tender: null`. Se agrupa primero y
    // recién después se le pregunta el método a la etapa `tender` de cada ocid, que es la que
    // lo tiene. Filtrar acá devolvía cero.
    {
      $match: {
        tag: "award",
        sourceYear: year,
        "amount.hasAmounts": true,
        "amount.primaryAmount": { $gt: 0, $lte: MAX_PLAUSIBLE_UYU },
      },
    },
    { $sort: { date: -1, _id: -1 } },
    { $group: { _id: "$ocid", doc: { $first: "$$ROOT" } } },
    { $replaceWith: "$doc" },
    { $addFields: { _fx: FX_SCALE } },
    { $unwind: "$awards" },
    { $unwind: "$awards.items" },
    { $unwind: "$awards.suppliers" },
    { $match: { "awards.items.classification.id": { $nin: [null, ""] }, "buyer.name": { $nin: [null, ""] } } },
    {
      $group: {
        _id: { buyer: ORGANISM_KEY, supplier: "$awards.suppliers.id", code: "$awards.items.classification.id" },
        buyerId: { $first: "$buyer.id" },
        buyerName: { $first: "$buyer.name" },
        supplierName: { $first: "$awards.suppliers.name" },
        codeDesc: { $first: "$awards.items.classification.description" },
        ocidSet: { $addToSet: "$ocid" },
        total: { $sum: UNWOUND_ITEM_UYU },
      },
    },
    { $addFields: { n: { $size: "$ocidSet" }, ocids: "$ocidSet" } },
    { $match: { n: { $gte: 5 }, total: { $gte: 1_500_000, $lte: MAX_PLAUSIBLE_UYU } } },
    { $sort: { n: -1, total: -1 } },
    { $limit: 60 },
  ]).allowDiskUse(true);

  const out: Lead[] = [];
  for (const row of rows) {
    // Segunda pasada: ¿cuántas de esas compras son efectivamente directas? Se le pregunta a la
    // etapa `tender` de cada ocid. Se exige mayoría para que la pista sea sobre compra directa
    // y no sobre una recurrencia licitada, que es otra cosa.
    const sample = row.ocids.slice(0, 12);
    const methods = await Promise.all(sample.map(o => tenderStageOf(o)));
    const known = methods.filter((m): m is { method: string; title: string } => m !== null);
    if (known.length < 3) continue;
    const directas = known.filter(m => /directa/i.test(m.method)).length;
    const share = directas / known.length;
    if (share < 0.6) continue;
    const organism = organismLabel(row.buyerId, row.buyerName);

    out.push({
      lane: "directa-repetida",
      subjectKey: slugSubject("directa", organism, claveProveedor(row._id.supplier, row.supplierName), row._id.code),
      subjectLabel: `${organism} · ${row.supplierName} · ${row.codeDesc ?? row._id.code}`,
      score: row.n * 3 + Math.log10(Math.max(row.total, 10)) * 6,
      amountUyu: row.total,
      contractCount: row.n,
      periodFrom: new Date(Date.UTC(year, 0, 1)),
      periodTo: now,
      facts: [
        { label: `Compras al mismo proveedor por el mismo artículo en ${year}`, value: String(row.n), raw: row.n, provenance: "ocid distintos agrupados por buyer.id + awards.suppliers.id + awards.items.classification.id" },
        { label: "De la muestra revisada, compras directas", value: `${directas} de ${known.length}`, raw: directas, provenance: "tender.procurementMethodDetails de la etapa tender de cada ocid" },
        { label: "Total adjudicado por el artículo", value: money(row.total), raw: Math.round(row.total), provenance: PROVENANCE_OWN },
        { label: "Promedio por compra", value: money(row.total / Math.max(row.n, 1)), raw: Math.round(row.total / Math.max(row.n, 1)), provenance: "cociente entre las dos filas anteriores" },
        { label: "Artículo", value: String(row.codeDesc ?? row._id.code), provenance: "awards.items.classification.description" },
      ],
      query: { ...organismQuery(row.buyerId, row.buyerName), supplierIds: [row._id.supplier], categoryId: [row._id.code], yearFrom: year, yearTo: year },
      ocids: row.ocids.slice(0, 12),
      ...NORM_DIRECTA,
      pressOrganism: organism,
      reproduce: `npx tsx src/jobs/daily-investigation.ts --lane=directa-repetida --dry-run`,
    });
    if (out.length >= 20) break;
  }
  return out;
}

export const LANES: Record<DailyLane, (now: Date) => Promise<Lead[]>> = {
  "pico-organismo": leadsPicoOrganismo,
  "proveedor-nuevo": leadsProveedorNuevo,
  "concentracion-rubro": leadsConcentracionRubro,
  "anomalia-sin-explicar": leadsAnomaliaSinExplicar,
  "oferente-unico": leadsOferenteUnico,
  "salto-precio": leadsSaltoPrecio,
  "reiteracion-nueva": leadsReiteracionNueva,
  "directa-repetida": leadsDirectaRepetida,
};
