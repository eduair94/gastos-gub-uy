/** Cuándo un día de adjudicaciones del portal queda incorporado (ver src/jobs/sync-portal-releases.ts). */

const DAY_MS = 86_400_000;
/** Noches que se insiste con una ficha que no contesta, o con una lista vacía de un día hábil. */
const PATIENCE_NIGHTS = 3;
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
  /** Cuántas noches se leyó este día, con ésta. */
  attempts: number;
}

export const isEmptyWeekday = (day: string, listed: number): boolean =>
  !listed && new Date(`${day}T00:00:00Z`).getUTCDay() % 6 !== 0;

/** Por qué el día sigue pendiente, o `null` si se puede cerrar. */
export function whyDayStaysOpen(result: DayResult): string | null {
  if (result.rejected > Math.max(1, result.integrated * MAX_REJECTED_SHARE)) {
    return `${result.rejected} of ${result.integrated} pages unreadable`;
  }
  if (result.attempts >= PATIENCE_NIGHTS) return null;
  if (result.unreachable) return `${result.unreachable} pages unanswered`;
  if (isEmptyWeekday(result.day, result.listed)) return "empty listing on a weekday";
  return null;
}

/** Un día cerrado con fichas ilegibles se repasa: el portal o el lector pueden haber cambiado. */
export function isDayDone(day: { open?: boolean | undefined; rejected: string[]; syncedAt: Date }, now = new Date()): boolean {
  if (day.open) return false;
  return !day.rejected.length || now.getTime() - day.syncedAt.getTime() < REJECTED_RETRY_DAYS * DAY_MS;
}
