import { Limiter } from './limiter'
import { tooManyRequests } from './too-many-requests'
import { getClientId } from '../middleware/rateLimit'

/**
 * A tight per-IP limiter for the on-demand pliego summary endpoint. Generating a
 * summary spends a shared FREE Gemini/Groq quota (per-model daily caps), so this
 * is much stricter than the global 60/min API bucket: a handful per minute and a
 * couple dozen per day per client, on top of the global limiter.
 *
 * In-memory, per-process — matches the existing rateLimit middleware. Good enough
 * to stop a single client draining the daily budget; not a distributed guarantee.
 */
const perMinute = new Limiter(4, 60_000)
const perDay = new Limiter(30, 24 * 60 * 60_000)

/**
 * Throws 429 when the caller has exceeded the per-minute or per-day generation
 * budget. Internal SSR/loopback traffic (clientId null) is never limited — but
 * the summary POST is only ever fired by a user click, not SSR.
 */
export function enforcePliegoSummaryLimit(event: any): void {
  const id = getClientId(event)
  if (id === null) return
  if (!perMinute.allow(id)) {
    throw tooManyRequests(event, 60, 'Demasiadas solicitudes. Probá de nuevo en un minuto.')
  }
  if (!perDay.allow(id)) {
    throw tooManyRequests(event, 3600, 'Alcanzaste el límite diario de resúmenes. Probá mañana.')
  }
}
