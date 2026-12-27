import { createError, getRequestHeader, type H3Event, readRawBody, setResponseHeader } from 'h3'
import { AssistantChatModel, type IAssistantChat } from '../../../shared/models/assistant_chat'
import { AssistantImageModel } from '../../../shared/models/assistant_image'
import { type AssistantChat, CHAT_MAX_AGE_MS, isChatId, MAX_CHATS, mergeChats, readChat, sameChat } from '../../utils/assistant/chats'
import { imageIds, isImageData, keptImages, MAX_IMAGE_BYTES } from '../../utils/assistant/images'
import { assertSameOrigin, getApiKey, requireUser } from './auth'
import { connectToDatabase } from './database'

/**
 * Las charlas de quien eligió guardarlas en su cuenta. Cada consulta lleva el `userId` de la sesión,
 * nunca uno que mandó el navegador. Nada de acá escribe en el registro lo que dice una charla.
 */

/** Guardadas y borradas juntas. Las borradas están vacías y se van solas (`expiresAt`). */
const MAX_ROWS = 500
/** Una charla pesa hasta 500 KB y una imagen hasta 600 KB, que en base64 son 800 KB. */
const MAX_BODY_CHARS = 1_200_000

/**
 * De quién son las charlas del pedido. `x-chat-owner` es la cuenta que la página cree tener abierta: si
 * la sesión cambió en el medio, el pedido no puede caer en la otra cuenta.
 */
export async function chatOwner(event: H3Event): Promise<string> {
  // Una clave de API se comparte con otros programas. Las charlas son sólo de la sesión web.
  if (getApiKey(event)) throw createError({ statusCode: 403, statusMessage: 'Las conversaciones se leen sólo desde la web' })
  if (event.method !== 'GET') assertSameOrigin(event)
  const { uid } = requireUser(event)
  if (getRequestHeader(event, 'x-chat-owner') !== uid) throw createError({ statusCode: 409, statusMessage: 'La sesión cambió' })
  setResponseHeader(event, 'cache-control', 'private, no-store')
  await connectToDatabase()
  return uid
}

export function chatIdParam(raw: unknown): string {
  if (!isChatId(raw)) throw createError({ statusCode: 400, statusMessage: 'Identificador inválido' })
  return raw
}

/** El cuerpo del pedido, con tope. */
export async function readChatBody(event: H3Event): Promise<unknown> {
  const raw = await readRawBody(event) ?? ''
  if (raw.length > MAX_BODY_CHARS) throw createError({ statusCode: 413, statusMessage: 'La conversación es demasiado larga' })
  try {
    return JSON.parse(raw)
  }
  catch {
    throw createError({ statusCode: 400, statusMessage: 'El cuerpo no es JSON' })
  }
}

const isDuplicate = (error: unknown) => (error as { code?: number })?.code === 11000
const expiry = (from: number) => new Date(from + CHAT_MAX_AGE_MS)

const columns = (chat: AssistantChat) => ({
  title: chat.title,
  renamedAt: chat.renamedAt,
  startedAt: chat.createdAt,
  activityAt: chat.updatedAt,
  body: JSON.stringify(chat),
  images: imageIds(chat),
  expiresAt: expiry(chat.updatedAt),
})

export async function listChats(userId: string) {
  const rows = await AssistantChatModel.find({ userId, deletedAt: null })
    .select('-_id chatId title renamedAt startedAt activityAt rev')
    .sort({ activityAt: -1 })
    .limit(MAX_CHATS)
    .lean()
  return rows.map(row => ({ id: row.chatId, title: row.title, renamedAt: row.renamedAt, createdAt: row.startedAt, updatedAt: row.activityAt, rev: row.rev }))
}

function storedChat(row: Pick<IAssistantChat, 'body'>): AssistantChat | null {
  try {
    return readChat(JSON.parse(row.body), Date.now())
  }
  catch {
    return null
  }
}

export async function readAccountChat(userId: string, chatId: string) {
  const row = await AssistantChatModel.findOne({ userId, chatId, deletedAt: null }).lean()
  const chat = row && storedChat(row)
  return row && chat ? { chat, rev: row.rev } : null
}

/**
 * Hace lugar en una cuenta llena: se va la charla sin uso hace más tiempo. Devuelve falso cuando ésa es
 * la nueva: una charla vieja que esta cuenta ya había soltado.
 */
async function makeRoom(userId: string, chat: AssistantChat): Promise<boolean> {
  const over = await AssistantChatModel.find({ userId, deletedAt: null })
    .select('-_id chatId activityAt')
    .sort({ activityAt: -1 })
    .skip(MAX_CHATS - 1)
    .lean()
  if (!over.length) return true
  if (chat.updatedAt <= over[0]!.activityAt) return false
  await AssistantChatModel.deleteMany({ userId, deletedAt: null, chatId: { $in: over.map(row => row.chatId) } })
  await sweepImages(userId)
  return true
}

/** Las imágenes que nombra una charla viva, las más nuevas primero. */
async function namedImages(userId: string): Promise<Set<string>> {
  const rows = await AssistantChatModel.find({ userId, deletedAt: null }).select('-_id images activityAt').lean()
  return keptImages(rows.map(row => ({ images: row.images, usedAt: row.activityAt })))
}

async function sweepImages(userId: string): Promise<void> {
  await AssistantImageModel.deleteMany({ userId, imageId: { $nin: [...await namedImages(userId)] } })
}

export async function readImage(userId: string, imageId: string): Promise<string | null> {
  const row = await AssistantImageModel.findOne({ userId, imageId })
  return row && `data:${row.mime};base64,${row.data.toString('base64')}`
}

/** Los primeros bytes de cada formato: el tipo que dice el navegador no alcanza. */
const SIGNATURES: [string, (bytes: Buffer) => boolean][] = [
  ['image/jpeg', bytes => bytes.subarray(0, 3).equals(Buffer.from([0xFF, 0xD8, 0xFF]))],
  ['image/png', bytes => bytes.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4E, 0x47]))],
  ['image/webp', bytes => bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP'],
]

export function readPicture(value: unknown): { mime: string, data: Buffer } | null {
  if (!isImageData(value)) return null
  const data = Buffer.from(value.slice(value.indexOf(',') + 1), 'base64')
  const mime = SIGNATURES.find(([, matches]) => matches(data))?.[0]
  return mime && data.length <= MAX_IMAGE_BYTES ? { mime, data } : null
}

/** Guarda una imagen que nombra una charla de la cuenta. Otra no tiene por dónde entrar. */
export async function writeImage(userId: string, imageId: string, value: unknown): Promise<void> {
  const picture = readPicture(value)
  if (!picture) throw createError({ statusCode: 400, statusMessage: 'La imagen no es válida' })
  if (!(await namedImages(userId)).has(imageId)) throw createError({ statusCode: 404, statusMessage: 'Ninguna conversación tiene esa imagen' })
  try {
    await AssistantImageModel.create({ userId, imageId, ...picture, expiresAt: expiry(Date.now()) })
  }
  catch (error) {
    // Llegó dos veces: una imagen nunca cambia bajo su identificador.
    if (!isDuplicate(error)) throw error
  }
}

export type ChatWrite = { goneAt: number } | { rev: number, chat?: AssistantChat }

/**
 * Junta la copia de un aparato con la de la cuenta. La escritura sólo entra sobre la revisión leída: dos
 * aparatos que guardan a la vez son dos uniones, una después de la otra.
 */
export async function writeChat(userId: string, chat: AssistantChat): Promise<ChatWrite> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const row = await AssistantChatModel.findOne({ userId, chatId: chat.id }).lean()
    if (row?.deletedAt) return { goneAt: row.deletedAt }
    if (!row) {
      if (await AssistantChatModel.countDocuments({ userId }) >= MAX_ROWS) throw createError({ statusCode: 409, statusMessage: 'Hay demasiadas conversaciones' })
      if (!await makeRoom(userId, chat)) return { goneAt: Date.now() }
      try {
        await AssistantChatModel.create({ userId, chatId: chat.id, rev: 1, ...columns(chat) })
        return { rev: 1 }
      }
      catch (error) {
        if (isDuplicate(error)) continue
        throw error
      }
    }
    const stored = storedChat(row)
    const merged = stored ? mergeChats(stored, chat) : chat
    const back = sameChat(merged, chat) ? {} : { chat: merged }
    if (stored && sameChat(merged, stored)) return { rev: row.rev, ...back }
    const { modifiedCount } = await AssistantChatModel.updateOne(
      { userId, chatId: chat.id, rev: row.rev, deletedAt: null },
      { $set: { ...columns(merged), rev: row.rev + 1 } },
    )
    if (!modifiedCount) continue
    const images = imageIds(merged)
    if (images.length) await AssistantImageModel.updateMany({ userId, imageId: { $in: images } }, { $set: { expiresAt: expiry(merged.updatedAt) } })
    if (row.images?.some(id => !images.includes(id))) await sweepImages(userId)
    return { rev: row.rev + 1, ...back }
  }
  throw createError({ statusCode: 503, statusMessage: 'La conversación se está guardando desde otro aparato' })
}

const emptied = () => {
  const now = Date.now()
  return { $set: { deletedAt: now, body: '', title: '', images: [], expiresAt: expiry(now) } }
}

export async function deleteChat(userId: string, chatId: string): Promise<void> {
  await AssistantChatModel.updateOne({ userId, chatId, deletedAt: null }, emptied())
  await sweepImages(userId)
}

export async function deleteAllChats(userId: string): Promise<void> {
  await AssistantChatModel.updateMany({ userId, deletedAt: null }, emptied())
  await sweepImages(userId)
}
