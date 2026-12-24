import { getQuery, type H3Event } from 'h3'
import { bodyText } from './body-text'

/**
 * Un `GET` con token NUNCA escribe.
 *
 * Los antivirus de correo y las vistas previas abren cada enlace de un correo antes que la persona.
 * Hasta el 24-12-2026 `/api/unsubscribe`, `/api/campaign/unsubscribe` y `/api/newsletter/frequency`
 * escribían con `GET`: el escáner daba de baja a quien no lo pidió. Ahora el `GET` lleva a una
 * página que pide confirmar, y sólo el `POST` escribe.
 */
export function unsubscribePageUrl(event: H3Event, page: string, extra: Record<string, string> = {}): string {
  return `${page}?${new URLSearchParams({ token: bodyText(getQuery(event).token), ...extra })}`
}
