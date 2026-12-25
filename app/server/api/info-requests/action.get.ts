import { defineEventHandler, getQuery, setResponseHeader } from 'h3'
import { bodyText } from '../../utils/body-text'
import { connectToDatabase } from '../../utils/database'
import { describeOwnerAction, infoRequestActionStore, isSignedLink } from '../../utils/info-request-action'

/**
 * Qué va a hacer el enlace de un aviso. Sólo lee: los antivirus de correo abren cada enlace.
 *
 * `signed` le dice al job que este servidor tiene el mismo INFO_REQUESTS_LINK_SECRET.
 */
export default defineEventHandler(async (event) => {
  setResponseHeader(event, 'Cache-Control', 'no-store')
  const token = bodyText(getQuery(event).token)
  const secret = process.env.INFO_REQUESTS_LINK_SECRET ?? ''
  if (!isSignedLink(token, secret)) return { success: true, signed: false, data: null }
  await connectToDatabase()
  return { success: true, signed: true, data: await describeOwnerAction(infoRequestActionStore, token, secret) }
})
