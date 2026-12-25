import type { IWebhookSubscription } from '../types/monitor'

/** Fallas seguidas y tiempo que tienen que juntarse para apagar una suscripción. */
export const DISABLE_AFTER_FAILURES = 15
export const DISABLE_AFTER_MS = 24 * 60 * 60 * 1000

/** Lo que vuelve a dejar sana una suscripción: una entrega correcta o una prueba correcta. */
export const WEBHOOK_HEALTHY = { $set: { active: true, failureCount: 0 }, $unset: { failingSince: '' } } as const

/**
 * El estado de una suscripción después de una entrega fallida.
 *
 * Hacen falta las dos condiciones. El job corre cada dos minutos y manda varias entregas por
 * corrida: con sólo el conteo, una caída de un minuto apagaba la suscripción para siempre.
 */
export function afterFailure(
  sub: Pick<IWebhookSubscription, 'failureCount' | 'failingSince'>, now: Date,
): { failureCount: number, failingSince: Date, active: boolean } {
  const failureCount = (sub.failureCount || 0) + 1
  const failingSince = sub.failingSince ?? now
  const dead = failureCount >= DISABLE_AFTER_FAILURES && now.getTime() - failingSince.getTime() >= DISABLE_AFTER_MS
  return { failureCount, failingSince, active: !dead }
}
