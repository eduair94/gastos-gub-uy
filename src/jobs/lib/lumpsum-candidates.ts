/**
 * Qué adjudicaciones pueden tener el total inflado por cantidad × monto global.
 *
 * Caso real: adjudicacion-53193 (Catastro, SURYPARK S.A., 2005). El feed trae 330.000 timbres a un
 * «precio unitario» de USD 3.316, o sea USD 1.094.280.000. La ficha oficial publica USD 4.201. La
 * propia ficha rotula mal el campo: sólo el total oficial decide.
 *
 * La forma del registro NO alcanza para decidir y no se usa. Hasta el 24-12-2026 el job pedía
 * cantidad ≥ 1.000, dos renglones como máximo y menos de 50.000 M. Con eso se le escapaban 51 de las
 * 550 adjudicaciones de más de 300 M: 450 tragamonedas (27.746 M contra 61,7 M), un formulario en
 * seis renglones (21.185 M contra 563.939 pesos). Ahora se compara TODA adjudicación sobre el piso.
 *
 * El cociente calculado/oficial separa los casos sin zona gris. De las 1.352 adjudicaciones de más de
 * 100 M (24-12-2026), 1.139 quedan entre 0,7 y 1,05 (la diferencia es el IVA), 95 superan 14 y sólo
 * cuatro caen entre 2 y 2,3. Esas cuatro no se tocan.
 *
 * ADVERTENCIA: las enmiendas (`awardUpdate`) quedan afuera a propósito. La ficha publica un solo
 * total por compra, y escribirlo sobre un ajuste se lo atribuye al documento equivocado.
 */

import { hasVerifiedOverride } from "../../../shared/utils/verified-override";

export const LUMPSUM_DEFAULTS = {
  /** Piso: por debajo, un total equivocado no mueve ninguna cifra publicada. */
  suspectMinUyu: Number(process.env.LUMPSUM_SUSPECT_MIN_UYU ?? 1e8),
  /** calculado/oficial desde el cual el total es un artefacto y no una diferencia de impuestos. */
  ratioMin: Number(process.env.LUMPSUM_RATIO_MIN ?? 5),
};

export type LumpsumOptions = Partial<typeof LUMPSUM_DEFAULTS>;

/** Días que se espera para releer una ficha que no dio un total comparable. El 24-12-2026 eran 30. */
const UNVERIFIED_RETRY_DAYS = 1;
/** Horas que se espera por una resolución que el portal no entregó. Sin espera, las que fallan siempre frenan la cola. */
const FAILED_RESOLUTION_RETRY_HOURS = 24;

/** El `$match` de las adjudicaciones a comparar. `isLumpsumSuspect()` aplica la regla completa. */
export function candidateMatchStage(o: LumpsumOptions = {}): Record<string, unknown> {
  const opts = { ...LUMPSUM_DEFAULTS, ...o };
  return {
    tag: "award",
    "amount.primaryAmount": { $gte: opts.suspectMinUyu },
    "amount.verifiedOverride": { $exists: false },
  };
}

interface AnyRelease {
  id?: unknown;
  amount?: { primaryAmount?: unknown; verifiedOverride?: unknown; totalAmounts?: unknown };
  /** Lista de etiquetas OCDS, p. ej. ["award"] o ["awardUpdate"]. Puede faltar. */
  tag?: unknown;
  awards?: Array<{
    suppliers?: Array<{ id?: string }>;
    documents?: Array<{ documentType?: string; url?: string }>;
    items?: Array<{ quantity?: number }>;
  }>;
}

const num = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : null;

/**
 * El total calculado desde el feed, en su moneda. `null` si la compra mezcla monedas: la ficha
 * publica un total por moneda y no se puede saber cuál de los dos reemplaza.
 */
export function storedTotal(release: AnyRelease): { currency: string; amount: number } | null {
  const raw = release?.amount?.totalAmounts;
  // `totalAmounts` es un Map en Mongoose y un objeto común con .lean().
  const entries = raw instanceof Map ? [...raw.entries()] : Object.entries(raw ?? {});
  if (entries.length !== 1) return null;
  const [currency, value] = entries[0] as [string, unknown];
  const amount = num(value);
  return amount === null ? null : { currency, amount };
}

/** La misma regla que `candidateMatchStage`, sobre un documento en mano, más la moneda única. */
export function isLumpsumSuspect(release: AnyRelease, o: LumpsumOptions = {}): boolean {
  const opts = { ...LUMPSUM_DEFAULTS, ...o };
  if (!Array.isArray(release?.tag) || !release.tag.includes("award")) return false;
  if (hasVerifiedOverride(release)) return false;
  const primary = num(release?.amount?.primaryAmount);
  return primary !== null && primary >= opts.suspectMinUyu && storedTotal(release) !== null;
}

/** Una cantidad de relleno menor no infla nada, o es de verdad: 1 lote, 12 meses. */
const FILLER_MIN_QUANTITY = 1_000;

/**
 * El feed repite una misma cantidad enorme en casi todos los renglones: es de relleno.
 *
 * Decide junto con `isPriceList`. Los medicamentos de la compra centralizada (adjudicacion-1074933) tampoco
 * publican cantidad en la ficha, pero el feed trae una distinta por renglón: es la que se compra.
 */
export function hasFillerQuantity(release: AnyRelease): boolean {
  const quantities = (release.awards ?? []).flatMap((a) => (a.items ?? []).map((i) => i.quantity));
  const times = new Map<unknown, number>();
  for (const quantity of quantities) times.set(quantity, (times.get(quantity) ?? 0) + 1);
  const [filler, repeats] = [...times.entries()].sort((a, b) => b[1] - a[1])[0] ?? [0, 0];
  return quantities.length >= 5 && Number(filler) >= FILLER_MIN_QUANTITY && repeats / quantities.length >= 0.9;
}

/** Lo que el job recuerda de una comparación, para no releer la ficha en cada corrida. */
export interface OfficialTotalCheck {
  storedTotal: number;
  storedCurrency: string;
  verified: boolean;
  /** Cuántas resoluciones se leyeron contra este total. */
  resolutionsRead?: number | undefined;
  /** La última vez que el portal no entregó una resolución. */
  resolutionFailedAt?: Date | undefined;
  checkedAt: Date;
}

/** Los adjuntos que declaran el total, del más directo al más largo. */
const RESOLUTION_TYPES = ["reiteracionGasto", "awardNotice"];

/** Las resoluciones que declaran el total de la compra. Con varios ganadores, el importe puede ser el de uno. */
export function resolutionUrls(release: AnyRelease): string[] {
  const awards = release.awards ?? [];
  if (new Set(awards.flatMap((a) => (a.suppliers ?? []).map((s) => s.id))).size !== 1) return [];
  const documents = awards.flatMap((a) => a.documents ?? []);
  const urls = RESOLUTION_TYPES.flatMap((type) => documents.filter((d) => d.documentType === type).map((d) => d.url));
  return [...new Set(urls.filter((url): url is string => Boolean(url)))];
}

/** Falta leer la ficha: nunca se leyó, cambió el total o su moneda, o la ficha no respondió hace un mes. */
export function needsPage(release: AnyRelease, previous: OfficialTotalCheck | undefined, now = new Date()): boolean {
  const stored = storedTotal(release);
  if (!previous || previous.storedTotal !== stored?.amount || previous.storedCurrency !== stored.currency) return true;
  return !previous.verified && now.getTime() - previous.checkedAt.getTime() > UNVERIFIED_RETRY_DAYS * 86_400_000;
}

/** Falta comparar contra la ficha, o contra una resolución si la ficha coincidió con el feed. */
export function needsCheck(release: AnyRelease, previous: OfficialTotalCheck | undefined, now = new Date()): boolean {
  if (!previous || needsPage(release, previous, now)) return true;
  if (!previous.verified || resolutionUrls(release).length <= (previous.resolutionsRead ?? 0)) return false;
  const failedAt = previous.resolutionFailedAt?.getTime() ?? 0;
  return now.getTime() - failedAt > FAILED_RESOLUTION_RETRY_HOURS * 3_600_000;
}

/** Verdadero cuando el total calculado supera tanto al oficial que es un artefacto. */
export function isArtifactConfirmed(
  computedTotal: number,
  officialTotal: number,
  o: LumpsumOptions = {},
): boolean {
  const opts = { ...LUMPSUM_DEFAULTS, ...o };
  if (!Number.isFinite(computedTotal) || !Number.isFinite(officialTotal)) return false;
  if (officialTotal <= 0 || computedTotal <= 0) return false;
  return computedTotal / officialTotal >= opts.ratioMin;
}
