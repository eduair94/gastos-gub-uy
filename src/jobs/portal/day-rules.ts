/** Cuándo un día de adjudicaciones del portal queda incorporado (ver src/jobs/sync-portal-releases.ts). */

const DAY_MS = 86_400_000;
/** Una lista vacía de un día hábil puede ser una falla del portal. Pasados estos días se acepta. */
const EMPTY_WEEKDAY_WAIT_DAYS = 7;
/** Cada cuánto se vuelve a leer un día que quedó con fichas ilegibles. */
const REJECTED_RETRY_DAYS = 7;
/** Parte de las compras integradas de un día que puede quedar ilegible. Con más, cambió el portal. */
const MAX_REJECTED_SHARE = 0.1;

export interface DayResult {
  /** `YYYY-MM-DD`. */
  day: string;
  listed: number;
  integrated: number;
  rejected: number;
  unreachable: number;
}

/** Por qué el día sigue pendiente, o `null` si se puede cerrar. */
export function whyDayStaysOpen(result: DayResult, now = new Date()): string | null {
  const at = new Date(`${result.day}T00:00:00Z`);
  if (result.unreachable) return `${result.unreachable} pages unanswered`;
  if (result.rejected > Math.max(1, result.integrated * MAX_REJECTED_SHARE)) {
    return `${result.rejected} of ${result.integrated} pages unreadable`;
  }
  const isWeekday = at.getUTCDay() % 6 !== 0;
  if (!result.listed && isWeekday && now.getTime() - at.getTime() < EMPTY_WEEKDAY_WAIT_DAYS * DAY_MS) {
    return "empty listing on a weekday";
  }
  return null;
}

/** Un día cerrado con fichas ilegibles se repasa: el portal o el lector pueden haber cambiado. */
export function isDayDone(day: { rejected: string[]; syncedAt: Date }, now = new Date()): boolean {
  return !day.rejected.length || now.getTime() - day.syncedAt.getTime() < REJECTED_RETRY_DAYS * DAY_MS;
}
