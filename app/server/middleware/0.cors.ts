import { defineEventHandler, sendNoContent, setResponseHeader, setResponseHeaders } from 'h3'
import { undocumentedParams } from '../utils/undocumented-params'

/** Sólo lectura. Una escritura desde el sitio de otro expondría la clave de quien la use. */
const READ_METHODS = 'GET, HEAD, OPTIONS'

/**
 * Deja leer la API pública desde el navegador de cualquier sitio.
 *
 * El origen `*` no habilita credenciales: el navegador no entrega la respuesta de un pedido con
 * cookies, así que la sesión de un usuario nunca queda a la vista de otro sitio.
 *
 * El nombre empieza con `0.` para correr antes del limitador: un `429` también lleva la cabecera y
 * la consulta previa (`OPTIONS`) no gasta lugar del cupo.
 */
export default defineEventHandler((event) => {
  if (!event.path.startsWith('/api/')) return
  const method = event.method
  if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') return

  setResponseHeaders(event, {
    'access-control-allow-origin': '*',
    'access-control-expose-headers': 'retry-after, x-undocumented-params',
  })
  const extra = event.path.includes('?') ? undocumentedParams(event.path) : []
  if (extra.length) setResponseHeader(event, 'x-undocumented-params', extra.join(', '))
  if (method !== 'OPTIONS') return

  setResponseHeaders(event, {
    'access-control-allow-methods': READ_METHODS,
    'access-control-allow-headers': 'x-api-key, authorization',
    'access-control-max-age': 86400,
  })
  return sendNoContent(event, 204)
})
