import { tokenize } from '../../../shared/utils/text'

export interface TranscriptSegment { t: number, txt: string }

/** Los subtítulos cortan la frase cada pocas palabras. Se busca y se muestra de a esta cantidad. */
const WINDOW = 8
const MAX_PASSAGES = 20

/**
 * Los pasajes que tienen todas las palabras buscadas, con el segundo en que empiezan.
 *
 * La ventana avanza de a media ventana: así una frase partida entre dos ventanas entra entera en una.
 */
export function findPassages(segments: TranscriptSegment[], query: string): { passages: { t: number, text: string }[], total: number } {
  const wanted = tokenize(query)
  if (!wanted.length) return { passages: [], total: 0 }
  const words = segments.map(segment => tokenize(segment.txt))
  const passages: { t: number, text: string }[] = []
  let total = 0
  for (let start = 0; start < segments.length;) {
    const inWindow = new Set(words.slice(start, start + WINDOW).flat())
    if (!wanted.every(word => inWindow.has(word))) {
      start += WINDOW / 2
      continue
    }
    total++
    if (passages.length < MAX_PASSAGES) {
      const from = Math.max(0, start - 2)
      passages.push({ t: segments[from]!.t, text: segments.slice(from, start + WINDOW + 2).map(s => s.txt).join(' ').replace(/\s+/g, ' ').trim() })
    }
    start += WINDOW
  }
  return { passages, total }
}
