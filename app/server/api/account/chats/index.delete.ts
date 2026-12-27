import { defineEventHandler } from 'h3'
import { chatOwner, deleteAllChats } from '../../../utils/assistant-chats'

/** Borra todas las conversaciones de la cuenta. */
export default defineEventHandler(async (event) => {
  await deleteAllChats(await chatOwner(event))
  return { success: true }
})
