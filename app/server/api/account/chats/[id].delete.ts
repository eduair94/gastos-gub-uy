import { defineEventHandler, getRouterParam } from 'h3'
import { chatIdParam, chatOwner, deleteChat } from '../../../utils/assistant-chats'

export default defineEventHandler(async (event) => {
  await deleteChat(await chatOwner(event), chatIdParam(getRouterParam(event, 'id')))
  return { success: true }
})
