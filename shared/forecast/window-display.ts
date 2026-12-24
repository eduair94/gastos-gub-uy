// Pure display clamp for an expectedWindow {start, end}. The recurrence math
// (shared/forecast/recurrence.ts) centers the window on `lastEventDate +
// medianDays`, ± a dispersion clamped up to MAX_DISP_DAYS (180 days). For an
// OVERDUE buyer (its cadence already elapsed), `start` lands in the past
// while `end` is still ahead — rendering that raw range produces a ~12-month
// span that visibly begins before today ("ago. 2025 – ago. 2026"), which
// reads as nonsense to a citizen reading a forecast. This never drops the
// row, it only clamps what's *displayed*.
//
// "Atrasado" exige que haya pasado la FECHA ESPERADA, que es el centro de la
// ventana. Que la ventana haya empezado no es atraso. Medido el 24-12-2026:
// 4.210 de 6.002 pronósticos visibles tenían la ventana empezada y sólo 2.129
// habían pasado su fecha esperada.
//
// Reused by both app/pages/analytics/anticipacion.vue and, later, Fase-2
// alert cards, so the clamp is defined once here rather than re-derived per
// caller.
export interface EffectiveWindow {
  start: Date;
  end: Date;
  state: WindowState;
}

/** `upcoming`: no empezó. `open`: empezó y su fecha esperada no pasó. `overdue`: la fecha esperada ya pasó. */
export type WindowState = "upcoming" | "open" | "overdue";

function toDate(v: Date | string): Date {
  // Clone rather than alias a passed-in Date, so callers can never mutate our
  // input through the returned value (and vice versa).
  return v instanceof Date ? new Date(v.getTime()) : new Date(v);
}

/**
 * Clamp an expectedWindow for display.
 * - state: see WindowState. The expected date is the midpoint of the window
 *   (expectedWindow() in recurrence.ts centers it on lastEventDate + median).
 * - effStart = max(start, now), but never past end: if now has somehow
 *   already passed end too (shouldn't happen given the read endpoint's own
 *   `expectedWindow.end >= now` filter, but this is a pure fn — guard it
 *   anyway), collapse to start = end rather than emit an inverted range.
 * - Invalid input (unparseable date string) never throws: returns the
 *   coerced (possibly `Invalid Date`) start/end unchanged with state 'upcoming',
 *   the same "don't guess, don't crash" contract the rest of this feature's
 *   pure math follows.
 */
export function effectiveWindow(start: Date | string, end: Date | string, now: Date | string): EffectiveWindow {
  const s = toDate(start);
  const e = toDate(end);
  const n = toDate(now);

  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime()) || Number.isNaN(n.getTime())) {
    return { start: s, end: e, state: "upcoming" };
  }

  if (s.getTime() >= n.getTime()) return { start: s, end: e, state: "upcoming" };

  const effStart = n.getTime() > e.getTime() ? e : n;
  const expected = (s.getTime() + e.getTime()) / 2;
  return { start: effStart, end: e, state: expected < n.getTime() ? "overdue" : "open" };
}
