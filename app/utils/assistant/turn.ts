import { ChatFailure, failureOf } from './failure'
import { type CallGuard, isConnectionError, unguarded } from './guard'
import type { ToolAnswer } from './mcp'
import { messageText, type ModelMessage, type ModelTool, parseArgs } from './messages'
import type { Ask } from './providers'

/** Una pregunta amplia encadena búsqueda, ficha y suma. Diez vueltas alcanzan y ponen un techo. */
export const MAX_ROUNDS = 10

export interface TurnOptions {
  ask: (request: Ask) => Promise<ModelMessage>
  /** Los modelos posibles, el mejor primero. Los que no están se sacan de esta misma lista. */
  models: string[]
  system: string
  history: ModelMessage[]
  question: ModelMessage
  tools: ModelTool[]
  callTool: (name: string, args: Record<string, unknown>) => Promise<ToolAnswer>
  guard?: CallGuard
  maxRounds?: number
}

export interface TurnResult {
  text: string
  model: string
  /** El lado del modelo: sus llamadas, los resultados y la respuesta. */
  trace: ModelMessage[]
  /** Se quedó sin vueltas antes de cerrar. */
  cut: boolean
}

/** Le pregunta al primer modelo, y al siguiente si ése no está. */
async function askOne({ ask, models, tools, guard = unguarded }: TurnOptions, messages: ModelMessage[], mayLook: boolean) {
  for (;;) {
    const model = models[0]
    if (!model) throw new ChatFailure('model')
    try {
      const message = await guard(signal => ask({ model, messages, tools: mayLook ? tools : [], signal }))
      return { message, model }
    }
    catch (error) {
      // Se deja pasar tal cual: `guardCall` la reconoce por su forma y decide si reintenta.
      if (isConnectionError(error)) throw new ChatFailure('connection', '', { cause: error })
      const failure = failureOf(error)
      // El que no contestó a tiempo va al final: «Reintentar» le pregunta a otro.
      if (failure.code === 'timeout' && models.length > 1) models.push(models.shift()!)
      if (failure.code !== 'model' || models.length === 1) throw failure
      models.shift()
    }
  }
}

/** Una pregunta: el modelo pide herramientas, se corren, lee los resultados y contesta. Igual en todos los motores. */
export async function runTurn(options: TurnOptions): Promise<TurnResult> {
  const { system, history, question, callTool, maxRounds = MAX_ROUNDS } = options
  const before: ModelMessage[] = [{ role: 'system', content: system }, ...history, question]
  const trace: ModelMessage[] = []

  for (let round = 0; ; round++) {
    const last = round >= maxRounds
    const closing: ModelMessage[] = last ? [{ role: 'user', content: 'Answer now with what you already found. Do not look up anything else.' }] : []
    const { message, model } = await askOne(options, [...before, ...trace, ...closing], !last)
    const calls = last ? [] : (message.tool_calls ?? []).filter(call => call?.id && call.function?.name)
    const text = messageText(message)
    if (!calls.length) {
      if (!text) throw new ChatFailure(last ? 'rounds' : 'blocked')
      trace.push({ role: 'assistant', content: text })
      return { text, model, trace, cut: last }
    }
    trace.push({ role: 'assistant', content: text || null, tool_calls: calls })
    // A la vez: las lecturas no dependen una de otra. Los resultados van en el orden en que se pidieron.
    const answers = await Promise.all(calls.map(async (call) => {
      try {
        return await callTool(call.function.name, parseArgs(call.function.arguments))
      }
      catch (error) {
        const failure = failureOf(error)
        // Una herramienta que falló se le cuenta al modelo. Un turno frenado terminó.
        if (failure.code === 'stopped' || failure.code === 'interrupted') throw failure
        return { text: failure.message, isError: true }
      }
    }))
    calls.forEach((call, index) => {
      const { text: output, isError } = answers[index]!
      trace.push({ role: 'tool', tool_call_id: call.id, content: isError ? `Error: ${output}` : output })
    })
  }
}
