import { defineEventHandler } from 'h3'
import { chatOwner, listChats } from '../../../utils/assistant-chats'

/** La lista de conversaciones con el asistente, sin sus textos. */
export default defineEventHandler(async event => ({ success: true, data: await listChats(await chatOwner(event)) }))
