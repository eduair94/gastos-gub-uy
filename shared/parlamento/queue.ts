/**
 * Qué sesión sin resumen se mira en cada corrida.
 *
 * Medido el 24/12/2026 sobre las últimas 60 sesiones: YouTube tarda entre horas y
 * once días en subtitular, cuatro entraron recién en el intento 11 de 12, y tres de
 * las ocho abandonadas que se revisaron ya tenían subtítulos.
 */
export interface QueuedSession {
  transcriptWords?: number | null
  transcriptAttempts?: number | null
  transcriptTriedAt?: Date | null
}

/** Debajo de esto no hay sesión que resumir: es un saludo o un video institucional. */
export const MIN_WORDS = 2_000
/** Intentos seguidos, uno por corrida: seis días a dos corridas por día. */
export const DAILY_ATTEMPTS = 12
/** Después, un intento por semana hasta este total: unos dos meses más. */
export const MAX_ATTEMPTS = 20
const WEEK_MS = 7 * 86_400_000

export function isDue(session: QueuedSession, now: Date): boolean {
  const words = session.transcriptWords ?? 0
  // La transcripción ya está: o es corta para siempre, o sólo falta el resumen.
  if (words > 0) return words >= MIN_WORDS
  const attempts = session.transcriptAttempts ?? 0
  if (attempts < DAILY_ATTEMPTS) return true
  if (attempts >= MAX_ATTEMPTS) return false
  return !session.transcriptTriedAt || now.getTime() - session.transcriptTriedAt.getTime() >= WEEK_MS
}

/** Las que tocan hoy: primero las menos intentadas, y entre iguales el orden que traían. */
export const nextUp = <T extends QueuedSession>(sessions: T[], now: Date): T[] =>
  sessions
    .filter(session => isDue(session, now))
    .sort((a, b) => (a.transcriptAttempts ?? 0) - (b.transcriptAttempts ?? 0))
