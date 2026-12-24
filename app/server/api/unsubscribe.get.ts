import { defineEventHandler, sendRedirect } from 'h3'
import { unsubscribePageUrl } from '../utils/email-link'

/**
 * La URL de `List-Unsubscribe` abierta como enlace. Sólo lleva a la página que pide confirmar.
 * La baja la hace el `POST` de un clic (unsubscribe.post.ts). Ver ../utils/email-link.ts.
 */
export default defineEventHandler(event => sendRedirect(event, unsubscribePageUrl(event, '/unsubscribe'), 302))
