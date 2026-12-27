// El turno del asistente: el bucle de herramientas, los topes, los motores y sus errores.
// Run: npx tsx tests/unit/assistant-turn.test.ts
import assert from 'node:assert/strict'
import { ChatFailure } from '../../app/utils/assistant/failure'
import { guardCall, type PageLife } from '../../app/utils/assistant/guard'
import { createMcpClient, parseRpc, toModelTools } from '../../app/utils/assistant/mcp'
import type { ModelMessage, ModelTool } from '../../app/utils/assistant/messages'
import { askProvider, budgetOf, failureFrom, modelsFor, PLACEHOLDER_SIGNATURE, PROVIDER_IDS } from '../../app/utils/assistant/providers'
import { forPuter, puterFailure } from '../../app/utils/assistant/puter'
import { runTurn, type TurnOptions } from '../../app/utils/assistant/turn'

const code = (expected: string) => (error: unknown) => {
  assert.ok(error instanceof ChatFailure, `esperaba un ChatFailure: ${String(error)}`)
  assert.equal(error.code, expected)
  return true
}
const TOOLS: ModelTool[] = [{ type: 'function', function: { name: 'search', description: 'x', parameters: { type: 'object' } } }]
const wants = (id: string, args = '{}', name = 'search'): ModelMessage => ({ role: 'assistant', content: null, tool_calls: [{ id, function: { name, arguments: args } }] })
const says = (content: string): ModelMessage => ({ role: 'assistant', content })

function turn(answers: (ModelMessage | Error)[], extra: Partial<TurnOptions> = {}) {
  const asked: { model: string, messages: ModelMessage[], tools: ModelTool[] }[] = []
  const options: TurnOptions = {
    ask: async ({ model, messages, tools }) => {
      asked.push({ model, messages: [...messages], tools })
      const next = answers.shift()
      if (!next) throw new Error('el bucle preguntó de más')
      if (next instanceof Error) throw next
      return next
    },
    models: ['a', 'b'],
    system: 'S',
    history: [],
    question: { role: 'user', content: '¿cuánto?' },
    tools: TOOLS,
    callTool: async (name, args) => ({ text: JSON.stringify({ name, args }), isError: false }),
    ...extra,
  }
  return { asked, options, run: () => runTurn(options) }
}

async function loop() {
  const simple = turn([wants('1', '{"q":"saceem"}'), says('Listo')])
  const done = await simple.run()
  assert.equal(done.text, 'Listo')
  assert.equal(done.cut, false)
  assert.deepEqual(done.trace.map(m => m.role), ['assistant', 'tool', 'assistant'])
  assert.match(String(simple.asked[1]!.messages.at(-1)!.content), /saceem/)

  // Argumentos rotos: la herramienta corre sin ninguno y el modelo lee qué le falta.
  const broken = turn([wants('1', '{"q":'), says('ok')])
  assert.equal(JSON.parse(String((await broken.run()).trace[1]!.content)).args.q, undefined)

  // Una herramienta que falla se le cuenta al modelo. Un turno frenado termina.
  const failing = turn([wants('1'), says('ok')], { callTool: async () => { throw new ChatFailure('tools', '503') } })
  assert.match(String((await failing.run()).trace[1]!.content), /^Error: /)
  await assert.rejects(turn([wants('1')], { callTool: async () => { throw new ChatFailure('stopped') } }).run(), code('stopped'))

  // Sin vueltas: la última pregunta va sin herramientas y pide cerrar.
  const endless = turn([wants('1'), wants('2'), says('Hasta acá')], { maxRounds: 2 })
  const closed = await endless.run()
  assert.equal(closed.cut, true)
  assert.deepEqual(endless.asked[2]!.tools, [])
  assert.match(String(endless.asked[2]!.messages.at(-1)!.content), /already found/)

  // El modelo que no está se saca. El que no contesta a tiempo va al final.
  const missing = turn([new ChatFailure('model'), says('ok')])
  assert.equal((await missing.run()).model, 'b')
  assert.deepEqual(missing.options.models, ['b'])
  const slow = turn([new ChatFailure('timeout')])
  await assert.rejects(slow.run(), code('timeout'))
  assert.deepEqual(slow.options.models, ['b', 'a'])
  await assert.rejects(turn([new ChatFailure('credit')]).run(), code('credit'))
  await assert.rejects(turn([new TypeError('Failed to fetch')]).run(), code('connection'))
  await assert.rejects(turn([says('')]).run(), code('blocked'))
}

async function clock() {
  await assert.rejects(guardCall(() => new Promise(() => {}), { timeoutMs: 20 }), code('timeout'))
  const stop = new AbortController()
  let cancelled = false
  const waiting = guardCall(signal => new Promise(() => signal.addEventListener('abort', () => { cancelled = true })), { timeoutMs: 5000, signal: stop.signal })
  stop.abort()
  await assert.rejects(waiting, code('stopped'))
  assert.ok(cancelled, 'frenar tiene que cancelar el pedido')

  // El teléfono cortó en segundo plano: al volver se repite una vez.
  let hidden = true
  const listeners = new Set<() => void>()
  const page: PageLife = {
    hidden: () => hidden,
    onReturn: (callback) => {
      listeners.add(callback)
      return () => listeners.delete(callback)
    },
  }
  let tries = 0
  const resumed = guardCall(async () => {
    if (++tries === 1) throw new TypeError('Failed to fetch')
    return 'ok'
  }, { timeoutMs: 1000, page })
  setTimeout(() => {
    hidden = false
    for (const callback of listeners) callback()
  }, 10)
  assert.equal(await resumed, 'ok')
  assert.equal(tries, 2)
  // A la vista, una conexión caída se informa: no se repite sola.
  tries = 0
  await assert.rejects(guardCall(async () => {
    tries++
    throw new TypeError('x')
  }, { timeoutMs: 1000, page }), code('connection'))
  assert.equal(tries, 1)
}

async function providers() {
  let sent: { url: string, init: RequestInit } | undefined
  const answer = (status: number, body: unknown) => (async (url: string, init: RequestInit = {}) => {
    sent = { url, init }
    return new Response(JSON.stringify(body), { status })
  }) as unknown as typeof fetch
  const signal = new AbortController().signal
  const history: ModelMessage[] = [{ role: 'user', content: 'x' }, wants('1'), { role: 'tool', tool_call_id: '1', content: '[]' }]

  for (const id of PROVIDER_IDS) {
    const message = await askProvider(answer(200, { choices: [{ message: says('hola') }] }), id, 'clave', { model: 'm', messages: history, tools: TOOLS, signal })
    assert.equal(message.content, 'hola')
    const body = JSON.parse(String(sent!.init.body))
    const extra = body.messages[1].tool_calls[0].extra_content
    // Gemini rechaza una llamada sin firma. Los demás rechazan el campo.
    if (id === 'gemini') assert.equal(extra.google.thought_signature, PLACEHOLDER_SIGNATURE)
    else assert.equal(extra, undefined)
    assert.equal(body.max_tokens, budgetOf(id).maxTokens)
    assert.ok(sent!.url.startsWith('https://'))
    assert.ok(!sent!.url.includes('clave'), 'la clave no puede ir en la dirección')
  }
  await assert.rejects(askProvider(answer(200, { choices: [{ finish_reason: 'content_filter' }] }), 'openai', 'k', { model: 'm', messages: [], tools: [], signal }), code('blocked'))

  assert.equal(failureFrom(401, '').code, 'key')
  assert.equal(failureFrom(400, '{"error":{"message":"API key not valid"}}').code, 'key')
  assert.equal(failureFrom(429, 'rate limit').code, 'busy')
  assert.equal(failureFrom(429, '{"code":"insufficient_quota"}').code, 'credit')
  assert.equal(failureFrom(413, '').code, 'long')
  assert.equal(failureFrom(404, 'model').code, 'model')
  assert.equal(failureFrom(500, 'lo que alguien escribió').detail, '500')

  const models = await modelsFor(answer(200, { data: [{ id: 'models/gemini-3.8-flash' }, { id: 'models/gemini-embedding-1' }, { id: 'models/gemini-3.8-flash-image' }] }), 'gemini', 'k')
  assert.deepEqual(models, ['gemini-flash-latest', 'gemini-3.8-flash'])
  await assert.rejects(modelsFor(answer(400, {}), 'gemini', 'k'), code('key'))
}

async function mcp() {
  assert.deepEqual(parseRpc('{"result":1}'), { result: 1 })
  assert.deepEqual(parseRpc('event: message\ndata: {"result":2}\n\n'), { result: 2 })
  assert.throws(() => parseRpc(''), code('tools'))
  const sent: any[] = []
  const client = createMcpClient((async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body))
    sent.push(body)
    const result = body.method === 'initialize'
      ? { instructions: 'I' }
      : body.method === 'tools/list' ? { tools: [{ name: 'a', inputSchema: { $schema: 'x', type: 'object' }, _meta: { core: true } }, { name: 'b' }] } : { content: [{ type: 'text', text: 'dato' }] }
    return new Response(JSON.stringify({ jsonrpc: '2.0', id: body.id, result }))
  }) as unknown as typeof fetch, '/mcp', 'x')
  const { instructions, tools } = await client.open()
  assert.equal(instructions, 'I')
  assert.deepEqual(toModelTools(tools).map(t => t.function.name), ['a', 'b'])
  assert.deepEqual(toModelTools(tools, true).map(t => t.function.name), ['a'])
  assert.equal(toModelTools(tools)[0]!.function.parameters.$schema, undefined)
  assert.deepEqual(await client.call('a', { q: 1 }, 5000), { text: 'dato', isError: false })
  assert.equal(sent.at(-1).params._meta.maxChars, 5000)
}

function puter() {
  const [message] = forPuter([{ ...wants('1', '{"q":"x"}'), content: 'Busco' }], 'gemini-3.8-flash')
  const blocks = message!.content as any[]
  assert.deepEqual(blocks.map(b => b.type), ['text', 'tool_use'])
  assert.deepEqual(blocks[1].input, { q: 'x' })
  assert.equal(blocks[1].extra_content.google.thought_signature, PLACEHOLDER_SIGNATURE)
  assert.equal((forPuter([wants('1')], 'gpt-5.6-luna')[0]!.content as any[])[0].extra_content, undefined)
  assert.equal(puterFailure({ error: { code: 'insufficient_funds' } }).code, 'credit')
  assert.equal(puterFailure({ status: 401, message: 'Unauthorized' }).code, 'session')
  assert.equal(puterFailure({ message: 'All upstream providers failed' }).code, 'model')
  assert.equal(puterFailure('?').code, 'failed')
}

async function main() {
  puter()
  await Promise.all([loop(), clock(), providers(), mcp()])
  console.log('assistant-turn: ok')
}
main().catch((error) => {
  console.error(error)
  process.exit(1)
})
