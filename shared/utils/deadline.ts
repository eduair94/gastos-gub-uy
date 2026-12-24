/**
 * Plazos de un llamado contra el reloj.
 *
 * TRAMPA. La fuente escribe la hora local de Uruguay con sufijo `Z`. Un cierre a las 10:00 en
 * Montevideo llega como `T10:00:00Z`, que en tiempo real son las 07:00. Compará un plazo con
 * `new Date()` y el llamado figura cerrado TRES HORAS antes del cierre. Medido el 24-12-2026:
 * 5.889 de 10.560 llamados cierran a las 10 o a las 11.
 *
 * `sourceClock()` devuelve la hora actual escrita como la escribe la fuente. Usala en TODA
 * comparación con `tenderPeriod` o `enquiryPeriod`. No la uses para guardar una fecha.
 */
const DAY_MS = 86_400_000;
/** Uruguay está en UTC−3 todo el año desde 2015. */
const URUGUAY_OFFSET_MS = 3 * 60 * 60 * 1000;

export function sourceClock(now: Date = new Date()): Date {
  return new Date(now.getTime() - URUGUAY_OFFSET_MS);
}

/** El instante real de una fecha escrita por la fuente. Es la inversa de `sourceClock()`. */
export function sourceInstant(written: Date | string): Date {
  return new Date(new Date(written).getTime() + URUGUAY_OFFSET_MS);
}

/**
 * Días de calendario hasta el cierre: 0 es hoy y 1 es mañana. `null` si no hay plazo o si ya pasó.
 *
 * No redondees horas: un cierre dentro de tres horas da 1 y el aviso dice "cierra mañana".
 */
export function daysUntilDeadline(end: Date | string | null | undefined, now: Date = new Date()): number | null {
  if (!end) return null;
  const deadline = new Date(end).getTime();
  const clock = sourceClock(now).getTime();
  if (Number.isNaN(deadline) || deadline < clock) return null;
  return Math.floor(deadline / DAY_MS) - Math.floor(clock / DAY_MS);
}
