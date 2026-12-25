/**
 * Totales leídos a mano en la resolución firmada.
 *
 * Son compras cuya ficha oficial repite el error del feed y cuya resolución es un escaneo o una tabla
 * que lib/stated-total.ts no puede leer. En casi todas, el organismo cargó el precio con la coma
 * corrida o el total de la línea como precio unitario: 960 kilos de puré a $ 1.068.000 el kilo, cuando
 * la resolución dice $ 106,80.
 *
 * CADA FILA guarda el total del feed que se leyó como falso. Si el feed lo cambia, la fila deja de valer
 * y la compra vuelve al camino común. El total es sin impuestos cuando la resolución lo permite, como
 * el resto del corpus. `basis` dice de dónde sale.
 *
 * PARA AGREGAR UNA. Abrí la resolución, anotá el total que declara y comprobá que la suma de las líneas
 * lo explique. No sirve un total que no concierne a la compra: la de pan del Hospital Español arrastra
 * al final el importe de otra, de 2011.
 */
import type { VerifiedOverride } from "../../../shared/utils/verified-override";
import { detalleUrl } from "./comprasestatales-total";

export interface HandReadTotal {
  feedTotal: number;
  total: number;
  currency: "UYU" | "USD";
  /** El archivo de la resolución. Sin él, el total sale de la ficha oficial. */
  document?: string;
  basis: string;
}

const RESOLUTIONS = "https://www.comprasestatales.gub.uy/Resoluciones/";

/** Leídas el 24-12-2026. */
export const HAND_READ_TOTALS: Record<string, HandReadTotal> = {
  "adjudicacion-304063": { feedTotal: 1_540_163_930, total: 1_540_163.93, currency: "UYU", document: "acta_304063.doc", basis: "total de $ 1.879.000 con IVA del 22 %, por hasta mil evaluaciones" },
  "adjudicacion-326540": { feedTotal: 423_007_200, total: 423_007.2, currency: "UYU", document: "acta_326540.doc", basis: "5.400 kg a $ 52,646 más 1.800 kg a $ 77,066" },
  "adjudicacion-393684": { feedTotal: 3_638_255_040, total: 3_622_185.6, currency: "UYU", document: "acta_393684.zip", basis: "240 contenedores por $ 3.549.144 más $ 73.041,60 de transporte y montaje, sin IVA" },
  "adjudicacion-395544": { feedTotal: 103_500_000, total: 20_700, currency: "USD", document: "reiter_395544.doc", basis: "crédito por U$S 25.254 con IVA del 22 %" },
  "adjudicacion-494423": { feedTotal: 1_986_390_720, total: 19_667_484, currency: "UYU", document: "acta_494423.doc", basis: "monto total de la contratación, readjudicada a una sola firma y exonerada de impuestos; el feed suma tres" },
  "adjudicacion-495903": { feedTotal: 352_162_650, total: 138_103, currency: "UYU", document: "acta_495903.pdf", basis: "precio anual de las 16 licencias, sin impuestos" },
  "adjudicacion-583813": { feedTotal: 21_902_463.15, total: 10_540_266.65, currency: "USD", document: "acta_583813.pdf", basis: "total general del plan de vacunación; el feed suma además una línea con ese mismo total" },
  "adjudicacion-601983": { feedTotal: 647_749_794, total: 24_918_142.71, currency: "UYU", document: "acta_601983.docx", basis: "monto total de la licitación por dos años, con impuestos" },
  "adjudicacion-690630": { feedTotal: 833_550_000, total: 833_550, currency: "UYU", document: "acta_690630.pdf", basis: "total de $ 1.016.931 con IVA del 22 %" },
  "adjudicacion-726947": { feedTotal: 1_026_858_208.8, total: 1_680_736.8, currency: "UYU", document: "acta_726947.pdf", basis: "total de $ 2.031.145,30 con impuestos; el puré vale $ 106,80" },
  "adjudicacion-733331": { feedTotal: 4_617_259_000, total: 1_385_080, currency: "UYU", document: "acta_733331.pdf", basis: "monto de la adjudicación más impuestos" },
  "adjudicacion-769134": { feedTotal: 1_259_747_900, total: 125_974.79, currency: "UYU", document: "acta_769134.PDF", basis: "precio unitario sin impuestos, una unidad" },
  "adjudicacion-876423": { feedTotal: 39_977_049, total: 39_977.05, currency: "USD", document: "acta_876423.pdf", basis: "total de USD 48.772 con IVA del 22 %" },
  "adjudicacion-1016798": { feedTotal: 255_890_663, total: 222_513.62, currency: "USD", document: "acta_1016798.pdf", basis: "1.150 módulos por 207.172,50 euros sin IVA, al arbitraje de 1,07405 que fija la resolución" },
  "adjudicacion-1053164": { feedTotal: 11_365_000, total: 11_365, currency: "USD", document: "acta_1053164.pdf", basis: "cotización adjudicada" },
  "adjudicacion-1084935": { feedTotal: 2_493_398_212.85, total: 55_513_109.09, currency: "UYU", document: "acta_1084935.pdf", basis: "monto anual de $ 61.064.420 con IVA del 10 %" },
  "adjudicacion-1096752": { feedTotal: 4_590_000, total: 4_590, currency: "USD", document: "acta_1096752.PDF", basis: "cotización adjudicada" },
  "adjudicacion-1100652": { feedTotal: 5_000_596, total: 1_185.2, currency: "USD", document: "acta_1100652.pdf", basis: "dos adjudicaciones en el mismo archivo: U$S 734,20 y U$S 451" },
  "adjudicacion-1164695": { feedTotal: 183_800_139.41, total: 204_453, currency: "USD", document: "reiter_1164695.pdf", basis: "monto del procedimiento reiterado" },
  // Las que siguen están bajo el piso de `candidateMatchStage`.
  "adjudicacion-1275699": { feedTotal: 80_880_000, total: 808_800, currency: "UYU", document: "acta_1275699.pdf", basis: "5.392 kg a $ 165 con IVA del 10 %, o sea $ 150 sin IVA" },
  "adjudicacion-1319692": { feedTotal: 48_269_377.0931, total: 383_505, currency: "UYU", document: "acta_1319692.pdf", basis: "suma de los seis montos adjudicados, con impuestos" },
  // El feed trae el mismo precio global en pesos y en dólares, y multiplica los dos. Con dos monedas el
  // corrector no compara solo: acá `feedTotal` es la parte en la moneda del total oficial.
  "adjudicacion-5484": { feedTotal: 53_159_750, total: 205_250, currency: "USD", basis: "total de la ficha; el feed lo multiplica por 259 validadores" },
  "adjudicacion-38858": { feedTotal: 157_500, total: 200_000, currency: "UYU", basis: "total de la ficha; el feed multiplica U$S 6.117 por 500 frascos" },
  "adjudicacion-63624": { feedTotal: 95_148_000, total: 1_585_800, currency: "UYU", basis: "total de la ficha; el feed lo multiplica por 60" },
};

/**
 * Renovaciones anuales de Casinos que repiten el contrato entero.
 *
 * La Dirección General de Casinos alquila salas por contratos de 180 o 200 meses. Publica una renovación
 * por año. Las dos primeras de cada contrato traen 12 meses. Las siguientes traen otra vez los 180 o 200:
 * el sitio sumaba el mismo contrato seis veces. Se cuentan 12 meses, al precio mensual que publica cada
 * una. Leído el 24-12-2026 en la ficha del contrato original, que lista las renovaciones.
 *
 * El organismo publica una renovación nueva cada enero. Si repite el contrato entero, agregala acá.
 */
const RENEWED_CONTRACTS = [
  { original: "332574", months: 180, monthly: 283_636.07, renewals: ["841686", "923515", "1008356", "1098452", "1213923", "1304291"] },
  { original: "328427", months: 200, monthly: 255_152, renewals: ["773001", "841990", "920893", "1011881", "1102142", "1208195"] },
  { original: "231087", months: 180, monthly: 64_859.5, renewals: ["1032584"] },
];

export const RENEWALS = new Map<string, { feedTotal: number; total: number; currency: string; original: string }>(RENEWED_CONTRACTS.flatMap(({ original, months, monthly, renewals }) =>
  renewals.map((id) => [`adjudicacion-${id}`, {
    feedTotal: monthly * months, total: monthly * 12, currency: "USD", original,
  }] as const)));

/** Todas las compras con un total leído a mano. */
export const HAND_READ_IDS = [...Object.keys(HAND_READ_TOTALS), ...RENEWALS.keys()];

type Release = { id?: string; amount?: { totalAmounts?: unknown } };

/** Lo que el feed suma en una moneda. `totalAmounts` es un Map en Mongoose y un objeto con `.lean()`. */
function feedTotalIn(release: Release, currency: string): number | null {
  const raw = release.amount?.totalAmounts;
  const value = raw instanceof Map ? raw.get(currency) : (raw as Record<string, unknown> | undefined)?.[currency];
  return typeof value === "number" ? value : null;
}

/** El total leído a mano para esta compra, mientras el feed siga publicando el que se comparó. */
export function handReadTotal(release: Release): {
  amount: number;
  currency: string;
  url: string;
  reason: VerifiedOverride["reason"];
  feedTotal: number;
} | null {
  const id = release.id ?? "";
  const read = HAND_READ_TOTALS[id];
  const renewal = RENEWALS.get(id);
  const row = read ?? renewal;
  const feedTotal = row ? feedTotalIn(release, row.currency) : null;
  if (!row || feedTotal === null || Math.abs(feedTotal - row.feedTotal) >= 1) return null;
  return { amount: row.total, currency: row.currency, feedTotal, ...source() };

  function source(): { url: string; reason: VerifiedOverride["reason"] } {
    if (renewal) return { url: detalleUrl(renewal.original), reason: "renewal-repeats-contract" };
    if (read?.document) return { url: RESOLUTIONS + read.document, reason: "stated-in-resolution" };
    return { url: detalleUrl(id.replace("adjudicacion-", "")), reason: "lumpsum-in-unit-price" };
  }
}
