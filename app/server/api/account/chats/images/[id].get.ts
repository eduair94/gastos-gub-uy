import { createError, defineEventHandler, getRouterParam } from 'h3'
import { chatIdParam, chatOwner, readImage } from '../../../../utils/assistant-chats'

export default defineEventHandler(async (event) => {
  const data = await readImage(await chatOwner(event), chatIdParam(getRouterParam(event, 'id')))
  if (!data) throw createError({ statusCode: 404, statusMessage: 'No encontramos esa imagen' })
  return { success: true, data }
})
