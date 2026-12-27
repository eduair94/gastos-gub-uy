import type { ChatTurn } from './chats'
import { askedText } from './images'
import { type ModelMessage, userMessage } from './messages'

/** Lo que cuesta una imagen, en letras de texto: unos 1.500 tokens. */
const IMAGE_CHARS = 6_000

const chars = (messages: ModelMessage[]) =>
  JSON.stringify(messages, (name, value) => name === 'image_url' ? 'x'.repeat(IMAGE_CHARS) : value).length

/** El lado del modelo en un turno, terminado en lo que leyó la persona. */
function traceOf({ answer }: ChatTurn, model: string): ModelMessage[] {
  if (!answer?.trace?.length) return [{ role: 'assistant', content: answer?.text ?? '' }]
  // Una firma de pensamiento sólo le sirve al modelo que la escribió.
  const trace = answer.model === model
    ? answer.trace
    : answer.trace.map(message => message.tool_calls
        ? { ...message, tool_calls: message.tool_calls.map(({ extra_content: _, ...call }) => call) }
        : message)
  const last = trace.at(-1)!
  return last.role === 'assistant' && !last.tool_calls ? trace : [...trace, { role: 'assistant', content: answer.text }]
}

/**
 * Los turnos contestados, el más viejo primero. Los últimos van enteros. Los de más atrás van como
 * pregunta y respuesta, sin los resultados, y pasado el tope no van. Una pregunta sin respuesta se
 * saltea: dos preguntas seguidas confunden al modelo.
 */
export function modelHistory(turns: ChatTurn[], model: string, limit: number, pictures: ReadonlyMap<string, string> = new Map()): ModelMessage[] {
  const groups: ModelMessage[][] = []
  let used = 0
  for (const turn of [...turns].reverse()) {
    if (!turn.answer) continue
    const sent = (turn.images ?? []).flatMap(image => pictures.get(image.id) ?? [])
    const question = userMessage(askedText(turn, sent.length), sent)
    let group = [question, ...traceOf(turn, model)]
    // Dos tercios del lugar para turnos enteros. El resto, para lo que se dijo antes.
    if (used + chars(group) > (limit * 2) / 3) group = [question, { role: 'assistant', content: turn.answer.text }]
    used += chars(group)
    if (used > limit) break
    groups.unshift(group)
  }
  return groups.flat()
}

/** El corpus se actualiza a diario: lo leído hace más de esto se vuelve a leer. */
const STALE_MS = 12 * 60 * 60_000

/** Le avisa al modelo que lo que leyó antes ya es viejo. '' mientras sirve. */
export function staleNote(turns: ChatTurn[], now: number): string {
  const read = turns.findLast(turn => turn.answer?.trace)?.answer?.at
  if (!read || now - read < STALE_MS) return ''
  return `This conversation continues from before. The earlier results were read on ${new Date(read).toISOString().slice(0, 10)}. Look the data up again if the question depends on it.`
}
