import { TIMBRE_VALUES_BY_SEMESTER } from '#shared/timbre-values'
import type { TimbreAct } from '#shared/timbre-acts'

/** Los años con valores publicados, del más nuevo al más viejo. */
export const TIMBRE_YEARS: readonly number[] = Object.keys(TIMBRE_VALUES_BY_SEMESTER).map(Number).sort((a, b) => b - a)

/** `[1er semestre, 2do semestre]` de un grupo (1 a 9), o null si el año no está publicado. */
export function timbreValues(year: number, grupo: number): readonly [number, number] | null {
  const row = TIMBRE_VALUES_BY_SEMESTER[year]
  const first = row?.[0][grupo - 1]
  const second = row?.[1][grupo - 1]
  return first === undefined || second === undefined ? null : [first, second]
}

/** El valor de un acto al cierre del año: desde 2026 hay uno solo por año. */
export function timbreValueOf(act: Pick<TimbreAct, 'grupo'>, year: number): number | null {
  return timbreValues(year, act.grupo)?.[1] ?? null
}

/**
 * Los dos años que compara la página.
 *
 * `latest` es el último publicado, que en diciembre ya es el del año que viene. `inForce` es el año
 * de hoy, o el último publicado si la tabla quedó atrás.
 */
export function timbreYears(today: Date): { latest: number, previous: number, inForce: number } {
  const latest = TIMBRE_YEARS[0]!
  // La hora de Uruguay, no la del servidor (UTC): el 31 de diciembre a la noche todavía rige el año.
  const year = Number(new Intl.DateTimeFormat('en', { timeZone: 'America/Montevideo', year: 'numeric' }).format(today))
  return { latest, previous: latest - 1, inForce: Math.min(year, latest) }
}
