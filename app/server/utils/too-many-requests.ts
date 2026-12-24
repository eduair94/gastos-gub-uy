import { createError, setResponseHeader } from 'h3'
import type { H3Error, H3Event } from 'h3'

/**
 * El error `429` del sitio. Lleva `Retry-After`: un cliente correcto espera ese tiempo, y sin la
 * cabecera reintenta enseguida.
 */
export function tooManyRequests(
  event: H3Event,
  retryAfter = 60,
  statusMessage = 'Too Many Requests - Please slow down',
): H3Error {
  setResponseHeader(event, 'Retry-After', retryAfter)
  return createError({
    statusCode: 429,
    statusMessage,
    data: { error: 'Rate limit exceeded', retryAfter },
  })
}
