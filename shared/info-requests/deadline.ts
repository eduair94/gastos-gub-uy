/**
 * Los días hábiles de un pedido de información. Un día es "YYYY-MM-DD" en Uruguay.
 *
 * Ante la duda, un feriado cuenta como no hábil. Uno de más atrasa el vencimiento. Uno de menos
 * acusa al organismo antes de tiempo.
 */
import { sourceClock } from "../utils/deadline";

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const FIRST_HOUR = 9;
const LAST_HOUR = 17;

/** El plazo del art. 15 de la ley 18.381, en días hábiles. La prórroga suma otro igual. */
export const REQUEST_DAYS = 20;

const FIXED = new Set(["01-01", "01-06", "05-01", "06-19", "07-18", "08-25", "11-02", "12-25"]);
/** Feriados que la Ley 16.805 corre al lunes. */
const MOVABLE = ["04-19", "05-18", "10-12"];
/** Lunes y martes de carnaval, y la semana de turismo de lunes a viernes, contados desde Pascua. */
const FROM_EASTER = [-48, -47, -6, -5, -4, -3, -2];

const parse = (day: string): number => Date.parse(`${day}T00:00:00Z`);
const format = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
const shift = (day: string, days: number): string => format(parse(day) + days * DAY_MS);
const weekday = (day: string): number => new Date(parse(day)).getUTCDay();

/** Domingo de Pascua (algoritmo gregoriano anónimo). */
function easter(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const g = Math.floor((8 * b + 13) / 25);
  const h = (19 * a + b - d - g + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return format(Date.UTC(year, Math.floor(n / 31) - 1, (n % 31) + 1));
}

/** Martes y miércoles van al lunes anterior. Jueves y viernes, al siguiente. */
function moved(day: string): string {
  const w = weekday(day);
  if (w === 2 || w === 3) return shift(day, 1 - w);
  return w === 4 || w === 5 ? shift(day, 8 - w) : day;
}

const holidaysByYear = new Map<number, Set<string>>();

function movingHolidays(year: number): Set<string> {
  let days = holidaysByYear.get(year);
  if (!days) {
    const sunday = easter(year);
    days = new Set([...MOVABLE.map(d => moved(`${year}-${d}`)), ...FROM_EASTER.map(n => shift(sunday, n))]);
    holidaysByYear.set(year, days);
  }
  return days;
}

export function isBusinessDay(day: string): boolean {
  const w = weekday(day);
  return w !== 0 && w !== 6 && !FIXED.has(day.slice(5)) && !movingHolidays(Number(day.slice(0, 4))).has(day);
}

/** El día hábil número `n` después de `day`, que no cuenta. */
export function addBusinessDays(day: string, n: number): string {
  let current = day;
  for (let left = n; left > 0;) {
    current = shift(current, 1);
    if (isBusinessDay(current)) left--;
  }
  return current;
}

export function uruguayClock(at: Date): { day: string; hour: number } {
  const local = sourceClock(at);
  return { day: local.toISOString().slice(0, 10), hour: local.getUTCHours() };
}

/** El job envía a las 9, 10… 17 de un día hábil. */
export function isSendingHour(at: Date): boolean {
  const { day, hour } = uruguayClock(at);
  return isBusinessDay(day) && hour >= FIRST_HOUR && hour <= LAST_HOUR;
}

/** La primera corrida del job que encuentra cumplidas las 24 horas del aviso. */
export function nextSendSlot(notifiedAt: Date): Date {
  let slot = Math.ceil((notifiedAt.getTime() + DAY_MS) / HOUR_MS) * HOUR_MS;
  while (!isSendingHour(new Date(slot))) slot += HOUR_MS;
  return new Date(slot);
}
