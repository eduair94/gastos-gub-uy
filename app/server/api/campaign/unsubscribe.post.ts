import { defineEventHandler, getRequestHeader, setHeader } from 'h3'
import { unsubscribeTokenFrom } from '../../utils/body-text'
import { campaignPage } from '../../utils/campaign-page'
import { connectToDatabase } from '../../utils/database'
import { resolveUnsubscribe } from '../../../../src/jobs/campaign/unsubscribe-core'

// Non-user (campaign_sends) token opt-out. Public and cross-origin by design:
// the List-Unsubscribe one-click POST comes from the recipient's mail client,
// and the token is the only credential. Idempotent — marks the send
// "unsubscribed" and suppresses the email for future campaign sends.
export default defineEventHandler(async (event) => {
  const token = await unsubscribeTokenFrom(event)
  if (!token) {
    return { success: false, message: 'Falta token' }
  }
  await connectToDatabase()
  const result = await resolveUnsubscribe(token)

  // El botón de la página de baja es un formulario: la persona espera una página, no JSON.
  if (getRequestHeader(event, 'accept')?.includes('text/html')) {
    setHeader(event, 'content-type', 'text/html; charset=utf-8')
    return result
      ? campaignPage('Te diste de baja', 'No vas a recibir más correos de esta campaña.')
      : campaignPage('No encontramos esa suscripción', 'El enlace pudo haber expirado o ya no es válido.')
  }
  return { success: !!result }
})
