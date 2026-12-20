import { defineEventHandler, getRequestHeader, sendRedirect } from 'h3'
import { aliasRedirectStatus, aliasRedirectUrl } from '../utils/canonical-host'
import { isInProcessRequest } from '../utils/request-origin'

/**
 * Manda los pedidos a un host alias (`conlatuya.checkleaked.com`) al host canónico con una
 * redirección permanente, mismo camino y consulta. Ver ../utils/canonical-host.ts.
 *
 * Va PRIMERO (el nombre ordena antes que apiAuth/auth/rateLimit/ssrConcurrency): un pedido al
 * alias no debe ocupar un lugar del semáforo de SSR ni contar contra el límite de nadie.
 * El chequeo de salud del deploy pega a 127.0.0.1, que no es alias: no lo toca.
 */
export default defineEventHandler((event) => {
  if (isInProcessRequest(event.node.req)) return
  const target = aliasRedirectUrl(getRequestHeader(event, 'host'), event.node.req.url || event.path)
  if (!target) return
  return sendRedirect(event, target, aliasRedirectStatus(event.method))
})
