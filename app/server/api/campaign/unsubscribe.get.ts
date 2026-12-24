import { defineEventHandler, getQuery, setHeader } from 'h3'
import { bodyText } from '../../utils/body-text'
import { campaignPage } from '../../utils/campaign-page'

/** El enlace de baja del correo. Pide confirmar y no escribe nada. Ver ../../utils/email-link.ts. */
export default defineEventHandler((event) => {
  setHeader(event, 'content-type', 'text/html; charset=utf-8')
  const token = bodyText(getQuery(event).token)
  if (!token) return campaignPage('Falta el token', 'El enlace no incluye un token válido de baja.')
  return campaignPage('¿Te damos de baja?', 'No vas a recibir más correos de esta campaña.', token)
})
