import { defineEventHandler, getRouterParam } from 'h3'
import { chatIdParam, chatOwner, readChatBody, writeImage } from '../../../../utils/assistant-chats'

export default defineEventHandler(async (event) => {
  const userId = await chatOwner(event)
  const { data } = (await readChatBody(event) ?? {}) as { data?: unknown }
  await writeImage(userId, chatIdParam(getRouterParam(event, 'id')), data)
  return { success: true }
})
