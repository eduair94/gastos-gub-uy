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
import { storedTotal } from "./lumpsum-candidates";

export interface HandReadTotal {
  feedTotal: number;
  total: number;
  currency: "UYU" | "USD";
  document: string;
  basis: string;
}

const RESOLUTIONS = "https://www.comprasestatales.gub.uy/Resoluciones/";

/** Leídas el 24-12-2026. */
export const HAND_READ_TOTALS: Record<string, HandReadTotal> = {
  "adjudicacion-326540": { feedTotal: 423_007_200, total: 423_007.2, currency: "UYU", document: "acta_326540.doc", basis: "5.400 kg a $ 52,646 más 1.800 kg a $ 77,066" },
  "adjudicacion-395544": { feedTotal: 103_500_000, total: 20_700, currency: "USD", document: "reiter_395544.doc", basis: "crédito por U$S 25.254 con IVA del 22 %" },
  "adjudicacion-583813": { feedTotal: 21_902_463.15, total: 10_540_266.65, currency: "USD", document: "acta_583813.pdf", basis: "total general del plan de vacunación; el feed suma además una línea con ese mismo total" },
  "adjudicacion-601983": { feedTotal: 647_749_794, total: 24_918_142.71, currency: "UYU", document: "acta_601983.docx", basis: "monto total de la licitación por dos años, con impuestos" },
  "adjudicacion-690630": { feedTotal: 833_550_000, total: 833_550, currency: "UYU", document: "acta_690630.pdf", basis: "total de $ 1.016.931 con IVA del 22 %" },
  "adjudicacion-726947": { feedTotal: 1_026_858_208.8, total: 1_680_736.8, currency: "UYU", document: "acta_726947.pdf", basis: "total de $ 2.031.145,30 con impuestos; el puré vale $ 106,80" },
  "adjudicacion-733331": { feedTotal: 4_617_259_000, total: 1_385_080, currency: "UYU", document: "acta_733331.pdf", basis: "monto de la adjudicación más impuestos" },
  "adjudicacion-769134": { feedTotal: 1_259_747_900, total: 125_974.79, currency: "UYU", document: "acta_769134.PDF", basis: "precio unitario sin impuestos, una unidad" },
  "adjudicacion-876423": { feedTotal: 39_977_049, total: 39_977.05, currency: "USD", document: "acta_876423.pdf", basis: "total de USD 48.772 con IVA del 22 %" },
  "adjudicacion-1053164": { feedTotal: 11_365_000, total: 11_365, currency: "USD", document: "acta_1053164.pdf", basis: "cotización adjudicada" },
  "adjudicacion-1096752": { feedTotal: 4_590_000, total: 4_590, currency: "USD", document: "acta_1096752.PDF", basis: "cotización adjudicada" },
  "adjudicacion-1100652": { feedTotal: 5_000_596, total: 1_185.2, currency: "USD", document: "acta_1100652.pdf", basis: "dos adjudicaciones en el mismo archivo: U$S 734,20 y U$S 451" },
  "adjudicacion-1164695": { feedTotal: 183_800_139.41, total: 204_453, currency: "USD", document: "reiter_1164695.pdf", basis: "monto del procedimiento reiterado" },
};

type Release = NonNullable<Parameters<typeof storedTotal>[0]> & { id?: string };

/** El total leído a mano para esta compra, mientras el feed siga publicando el que se comparó. */
export function handReadTotal(release: Release): { amount: number; currency: string; url: string } | null {
  const read = HAND_READ_TOTALS[release.id ?? ""];
  if (!read) return null;
  const stored = storedTotal(release);
  if (!stored || stored.currency !== read.currency || Math.abs(stored.amount - read.feedTotal) >= 1) return null;
  return { amount: read.total, currency: read.currency, url: RESOLUTIONS + read.document };
}
