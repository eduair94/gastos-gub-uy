import { createError, defineEventHandler, getRouterParam } from 'h3'
import { chatIdParam, chatOwner, readChatBody, writeChat } from '../../../utils/assistant-chats'
import { readChat } from '../../../../utils/assistant/chats'

/** Junta la conversación que manda un aparato con la de la cuenta. */
export default defineEventHandler(async (event) => {
  const userId = await chatOwner(event)
  const chat = readChat(await readChatBody(event), Date.now())
  if (!chat || chat.id !== chatIdParam(getRouterParam(event, 'id'))) throw createError({ statusCode: 400, statusMessage: 'La conversación no es válida' })
  return { success: true, data: await writeChat(userId, chat) }
})
