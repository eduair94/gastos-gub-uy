/**
 * Las notas diarias retiradas por un error de método.
 *
 * QUÉ PASÓ. Hasta el 24-12-2026, seis carriles de src/jobs/lib/daily-leads.ts medían mal:
 *   - `concentracion-rubro`, `proveedor-nuevo` y `directa-repetida` le atribuían a una empresa el monto
 *     entero de cada compra, también lo que ganaron otras. Una nota decía que una empresa vendió
 *     $ 5.700 millones de fosfomicina. El rubro movió $ 18 millones y la mayor vendedora era otra.
 *   - `salto-precio` mezclaba unidades y monedas. Una nota decía que la guardia de seguridad subió 602
 *     veces. La hora había pasado de $ 371 a $ 399.
 *   - `pico-organismo` sumaba los dos meses calendario enteros que toca una ventana de 30 días.
 *   - `reiteracion-nueva` tomaba el total de la ficha oficial, que repite un error de carga de UTE. Una
 *     nota decía $ 11.790 millones por licencias que la resolución firmada fija en $ 13,9 millones.
 *
 * QUÉ HACE EL SITIO. La nota sale de las listas y del sitemap. Su dirección sigue respondiendo y dice
 * por qué se retiró, sin repetir la cifra. El documento queda en la base.
 */

/** El primer día con el método corregido. */
const METHOD_FIXED_ON = "2026-12-25";

export type WithdrawalReason = "not-first" | "shared-amount" | "mixed-price" | "wide-window" | "wrong-total";

const REASON_BY_LANE: Record<string, WithdrawalReason> = {
  "concentracion-rubro": "shared-amount",
  "proveedor-nuevo": "shared-amount",
  "directa-repetida": "shared-amount",
  "salto-precio": "mixed-price",
  "pico-organismo": "wide-window",
  "reiteracion-nueva": "wrong-total",
};

/**
 * Decían «primera adjudicación» de una empresa que ya le vendía al Estado. El carril buscaba los
 * antecedentes con el RUT de 2025 (`R…`) y no veía los de antes (`R/…`). Doriler tenía 69 registros.
 */
const REASON_BY_SLUG: Record<string, WithdrawalReason> = {
  "2026-09-08-doriler-sociedad-anonima": "not-first",
  "2026-09-13-forttete-moreira-gustavo-fabian": "not-first",
  "2026-09-16-bertolino-bonet-ramiro-andres": "not-first",
  "2026-09-29-origenes-representacion-sas": "not-first",
  "2026-10-10-castelo-scelza-ariel-albeniz": "not-first",
  "2026-11-11-morales-becerra-amalio": "not-first",
};

/** Las que se volvieron a medir el 24-12-2026 y se sostienen: la cifra publicada no exagera la real. */
const STILL_TRUE = [
  "2026-08-31-direccion-general-del-registro-de-estado-civil",
  "2026-09-17-gestion-de-proyecto-otras-manos",
  "2026-10-02-intendencia-de-salto",
  "2026-11-19-instituto-nacional-de-inclusion-social-adolescente",
  "2026-11-25-banco-de-la-republica-del-uruguay",
  "2026-11-29-consejo-de-educacion-secundaria",
  "2026-12-17-junta-departamental-de-montevideo",
  "2026-12-20-auditoria-interna-de-la-nacion",
];

interface NoteKey { slug?: unknown; dayKey?: unknown; lane?: unknown }

export function withdrawalReason(note: NoteKey): WithdrawalReason | null {
  if (String(note.dayKey) >= METHOD_FIXED_ON || STILL_TRUE.includes(String(note.slug))) return null;
  return REASON_BY_SLUG[String(note.slug)] ?? REASON_BY_LANE[String(note.lane)] ?? null;
}

/** Lo mismo para Mongo. */
export const WITHDRAWN_NOTES = {
  dayKey: { $lt: METHOD_FIXED_ON },
  lane: { $in: Object.keys(REASON_BY_LANE) },
  slug: { $nin: STILL_TRUE },
};

/** Las notas que el sitio muestra. */
export const PUBLISHED_NOTES = { status: "published", $nor: [WITHDRAWN_NOTES] };

interface DailyIssue {
  dayKey: string;
  title: string;
  excerpt: string;
  notes?: Array<{ slug: string; lane: string }> | undefined;
}

/**
 * Una edición del newsletter sin sus notas retiradas. El título y la bajada salían de la primera nota:
 * si era una de ésas, también se reemplazan.
 */
export function withoutWithdrawnNotes<T extends DailyIssue>(issue: T): T & { withdrawnNotes: number } {
  const notes = issue.notes ?? [];
  const kept = notes.filter((note) => !withdrawalReason({ ...note, dayKey: issue.dayKey }));
  const leadWithdrawn = notes.length > 0 && kept[0] !== notes[0];
  return {
    ...issue,
    notes: kept,
    withdrawnNotes: notes.length - kept.length,
    ...(leadWithdrawn
      ? {
          title: `Edición del ${issue.dayKey.split("-").reverse().join("-")}`,
          excerpt: "Retiramos la nota principal de esta edición: su cifra tenía un error de método.",
        }
      : {}),
  };
}
