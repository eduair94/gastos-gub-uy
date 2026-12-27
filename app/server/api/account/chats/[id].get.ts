import { createError, defineEventHandler, getRouterParam } from 'h3'
import { chatIdParam, chatOwner, readAccountChat } from '../../../utils/assistant-chats'

export default defineEventHandler(async (event) => {
  const data = await readAccountChat(await chatOwner(event), chatIdParam(getRouterParam(event, 'id')))
  if (!data) throw createError({ statusCode: 404, statusMessage: 'No encontramos esa conversación' })
  return { success: true, data }
})
