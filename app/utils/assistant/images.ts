import type { ChatImage, ChatTurn } from './chats'

/**
 * Las imágenes que manda quien pregunta: cuáles se aceptan, cuáles se guardan y cuáles vuelven al
 * modelo. El navegador y la cuenta usan las mismas reglas.
 *
 * Una imagen vive mientras una charla guardada la nombre. Nadie las borra a mano: se barren.
 */
export interface ChatPicture extends ChatImage {
  /** Los bytes, como dirección `data:`. */
  data: string
}

export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] as const
/** El original de un teléfono. Más que esto tarda en abrirse. */
const MAX_ORIGINAL_BYTES = 25_000_000
export const MAX_IMAGE_BYTES = 600_000
/** Las de las charlas usadas por último: 36 MB como mucho. */
export const MAX_KEPT_IMAGES = 60
/** Por pregunta, con las propias: quien pregunta paga cada imagen de nuevo en cada llamada. */
export const MODEL_IMAGES = 4

/** El lado largo que los modelos leen sin achicar, y después lo que entre. */
const STEPS: [longSide: number, quality: number][] = [[1568, 0.8], [1568, 0.65], [1280, 0.65], [1024, 0.55]]

/** Sólo esto se dibuja como imagen, venga de donde venga. */
export const isImageData = (value: unknown): value is string =>
  typeof value === 'string' && /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(value)

export const imageIds = (chat: { turns: ChatTurn[] } | undefined): string[] =>
  chat?.turns.flatMap(turn => turn.images?.map(image => image.id) ?? []) ?? []

/** Las que quedan: las más nuevas de las charlas usadas por último. */
export function keptImages(chats: { images?: string[], usedAt: number }[]): Set<string> {
  const newestFirst = [...chats].sort((a, b) => b.usedAt - a.usedAt).flatMap(chat => [...(chat.images ?? [])].reverse())
  return new Set(newestFirst.slice(0, MAX_KEPT_IMAGES))
}

/** Las imágenes de antes que van otra vez con una pregunta que trae `own`. */
export const imagesToResend = (turns: ChatTurn[], own: number): string[] =>
  imageIds({ turns: turns.filter(turn => turn.answer) }).reverse().slice(0, Math.max(0, MODEL_IMAGES - own))

/** La pregunta como la lee el modelo. Dice cuántas de sus imágenes ya no van. */
export function askedText({ question, images = [] }: Pick<ChatTurn, 'question' | 'images'>, sent: number): string {
  const missing = images.length - sent
  const text = question || 'Look at the picture and tell me what this site has about it.'
  return missing > 0 ? `${text}\n\n[${missing} earlier picture(s) were here. Ask for them again if you need to see them.]` : text
}

export function dataUrlBytes(dataUrl: string): number {
  const payload = dataUrl.slice(dataUrl.indexOf(',') + 1)
  return Math.floor((payload.length * 3) / 4) - (payload.endsWith('==') ? 2 : payload.endsWith('=') ? 1 : 0)
}

/** El tamaño del dibujo: el lado largo con tope, sin deformar y sin agrandar. */
export function fitWithin(width: number, height: number, longSide: number) {
  const scale = Math.min(1, longSide / Math.max(width, height, 1))
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

export type PictureProblem = 'type' | 'size' | 'unreadable'

/**
 * El archivo elegido, chico y listo para mandar. Dibujarlo en un lienzo deja sólo los píxeles: los datos
 * de la foto, con su ubicación, no salen del aparato.
 */
export async function preparePicture(file: File, id: string): Promise<ChatPicture | PictureProblem> {
  if (!IMAGE_TYPES.includes(file.type as typeof IMAGE_TYPES[number])) return 'type'
  if (file.size > MAX_ORIGINAL_BYTES) return 'size'
  // `from-image` aplica la rotación de la foto antes de perder ese dato.
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => null)
  if (!bitmap) return 'unreadable'
  try {
    for (const [longSide, quality] of STEPS) {
      const { width, height } = fitWithin(bitmap.width, bitmap.height, longSide)
      const canvas = Object.assign(document.createElement('canvas'), { width, height })
      const context = canvas.getContext('2d')
      if (!context) return 'unreadable'
      context.drawImage(bitmap, 0, 0, width, height)
      let data = canvas.toDataURL('image/webp', quality)
      if (!data.startsWith('data:image/webp')) {
        // El navegador que no escribe WebP devuelve PNG. JPEG pesa mucho menos, pero pinta lo
        // transparente de negro: va un fondo blanco.
        context.globalCompositeOperation = 'destination-over'
        context.fillStyle = 'white'
        context.fillRect(0, 0, width, height)
        data = canvas.toDataURL('image/jpeg', quality)
      }
      if (dataUrlBytes(data) <= MAX_IMAGE_BYTES) return { id, width, height, data }
    }
    return 'size'
  }
  finally {
    bitmap.close()
  }
}
