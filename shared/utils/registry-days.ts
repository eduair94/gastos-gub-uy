import { sourceClock } from './deadline'

export interface RegistryDay { day: string, count: number, uyu: number }

/** Un día hábil carga cientos de adjudicaciones. Un fin de semana o un feriado, menos de diez. */
const WORKDAY_FLOOR = 50
const DAY_MS = 864e5

/** El día en curso según el reloj del registro, que escribe la hora de Uruguay sin zona. */
export function registryToday(now: Date = new Date()): string {
  return sourceClock(now).toISOString().slice(0, 10)
}

/** Desde cuándo leer para tener `days` días ENTEROS, contando el día en curso. */
export function registrySince(days: number, now: Date = new Date()): Date {
  return new Date(Date.parse(`${registryToday(now)}T00:00:00Z`) - (days - 1) * DAY_MS)
}

/**
 * Los últimos `days` días del registro, del más nuevo al más viejo y sin huecos.
 *
 * Mongo no devuelve los días sin adjudicaciones. Tomar la primera fila como «hoy» publicaba las del
 * viernes como «cargadas hoy» todo el fin de semana.
 *
 * `workday` mide sólo días cerrados: el día en curso todavía se llena.
 */
export function summariseRegistryDays(rows: RegistryDay[], days: number, now: Date = new Date()) {
  const byDay = new Map(rows.map(r => [r.day, r]))
  const start = Date.parse(`${registryToday(now)}T00:00:00Z`)
  const series = Array.from({ length: days }, (_, i): RegistryDay => {
    const day = new Date(start - i * DAY_MS).toISOString().slice(0, 10)
    return byDay.get(day) ?? { day, count: 0, uyu: 0 }
  })

  const closed = series.slice(1).map(d => d.count)
  const work = closed.filter(n => n >= WORKDAY_FLOOR)
  const rest = closed.filter(n => n < WORKDAY_FLOOR)
  return {
    today: series[0]!,
    series,
    workday: work.length
      ? {
          average: Math.round(work.reduce((a, b) => a + b, 0) / work.length),
          min: Math.min(...work),
          max: Math.max(...work),
          restMax: rest.length ? Math.max(...rest) : null,
        }
      : null,
  }
}
