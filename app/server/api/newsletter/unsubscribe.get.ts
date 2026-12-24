import { defineEventHandler, sendRedirect } from 'h3'
import { unsubscribePageUrl } from '../../utils/email-link'

/** La URL de `List-Unsubscribe` del boletín, abierta como enlace. Ver ../../utils/email-link.ts. */
export default defineEventHandler(event => sendRedirect(event, unsubscribePageUrl(event, '/newsletter/unsubscribe'), 302))
