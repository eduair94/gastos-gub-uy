import { defineEventHandler, readBody } from 'h3'
import { bodyText } from '../../utils/body-text'
import { connectToDatabase } from '../../utils/database'
import { applyOwnerAction, infoRequestActionStore } from '../../utils/info-request-action'

/** Aplica la acción de un enlace. El token firmado es la única credencial. */
export default defineEventHandler(async (event) => {
  const body = await readBody<{ token?: unknown } | null>(event)
  await connectToDatabase()
  return {
    success: true,
    data: await applyOwnerAction(infoRequestActionStore, bodyText(body?.token), process.env.INFO_REQUESTS_LINK_SECRET ?? ''),
  }
})
