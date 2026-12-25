import { defineEventHandler, getQuery, setResponseHeader } from 'h3'
import { bodyText } from '../../utils/body-text'
import { connectToDatabase } from '../../utils/database'
import { describeOwnerAction, infoRequestActionStore } from '../../utils/info-request-action'

/** Qué va a hacer el enlace de un aviso. Sólo lee: los antivirus de correo abren cada enlace. */
export default defineEventHandler(async (event) => {
  setResponseHeader(event, 'Cache-Control', 'no-store')
  await connectToDatabase()
  return {
    success: true,
    data: await describeOwnerAction(infoRequestActionStore, bodyText(getQuery(event).token), process.env.INFO_REQUESTS_LINK_SECRET ?? ''),
  }
})
