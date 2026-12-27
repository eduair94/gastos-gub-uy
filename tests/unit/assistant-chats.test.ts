// Las charlas guardadas: topes, copias que se juntan, cuenta conectada y lo que lee el modelo.
// Run: npx tsx tests/unit/assistant-chats.test.ts
import assert from 'node:assert/strict'
import { memoryChatStore } from '../../app/utils/assistant/chat-db'
import { type ChatApi, createAssistantChats, type RemoteSummary } from '../../app/utils/assistant/chat-sync'
import { type AssistantChat, blankChat, CHAT_MAX_AGE_MS, type ChatTurn, fitChat, jsonBytes, MAX_CHATS, mergeChats, newChatId, readChat, readTrace, sameChat, summaryOf, titleFrom } from '../../app/utils/assistant/chats'
import { modelHistory, staleNote } from '../../app/utils/assistant/history'
import { imagesToResend, isImageData, keptImages } from '../../app/utils/assistant/images'

const NOW = 1_800_000_000_000
let clock = NOW
const tick = () => ++clock
const turnOf = (question: string, text?: string, at = tick()): ChatTurn =>
  ({ id: newChatId(), question, askedAt: at, at, ...(text ? { answer: { text, at, model: 'puter:a' } } : { unanswered: 'stopped' }) })
const chatOf = (...turns: ChatTurn[]): AssistantChat =>
  ({ ...blankChat(turns[0]!.askedAt), title: '', updatedAt: turns.at(-1)!.at, turns })

function shape() {
  const chat = chatOf(turnOf('¿Cuánto gastó ANCAP?', 'Mucho'))
  const read = readChat(JSON.parse(JSON.stringify(chat)), clock)!
  assert.equal(read.title, '¿Cuánto gastó ANCAP?')
  assert.equal(readChat({ ...chat, v: 9 }, clock), null)
  assert.equal(readChat({ ...chat, turns: [] }, clock), null)
  // Un código de falla que no existe se lee como un corte.
  assert.equal(readChat({ ...chat, turns: [{ ...turnOf('x'), unanswered: '<b>' }] }, clock)!.turns[0]!.unanswered, 'interrupted')
  // Un reloj adelantado no deja la charla arriba para siempre.
  assert.ok(readChat({ ...chat, updatedAt: clock * 2 }, clock)!.updatedAt < clock + 86_400_000)
  assert.ok(titleFrom('palabra '.repeat(40)).length <= 61)

  const answer = { text: 'x', at: clock, model: 'm', blocks: [
    { kind: 'cards', cards: [{ url: '/contracts/1', title: 'T' }, { url: 'javascript:alert(1)', title: 'malo' }] },
    { kind: 'otra', cards: [1] },
    { kind: 'series', points: [] },
  ] }
  const blocks = readChat({ ...chat, turns: [{ ...turnOf('x'), answer }] }, clock)!.turns[0]!.answer!.blocks!
  assert.equal(blocks.length, 1)
  assert.ok(!JSON.stringify(blocks).includes('javascript:'))

  // Una llamada sin su resultado hace fallar al proveedor: la traza entera se descarta.
  const calls = { role: 'assistant', tool_calls: [{ id: '1', function: { name: 'a', arguments: '{}' } }] }
  assert.equal(readTrace([calls]), undefined)
  assert.equal(readTrace([calls, { role: 'tool', tool_call_id: '1', content: 'r' }])!.length, 2)

  const heavy = chatOf(...Array.from({ length: 30 }, (_, i) => turnOf(`p${i}`, 'x'.repeat(30_000))))
  const fitted = fitChat(heavy)
  assert.ok(jsonBytes(fitted) <= 500_000)
  assert.equal(fitted.turns.at(-1)!.question, 'p29')
  // Una sola pregunta con muchas consultas también entra: pierde sus notas y no la respuesta.
  const single = turnOf('una', 'respuesta')
  single.answer!.trace = [{ role: 'assistant', content: 'x'.repeat(900_000) }]
  const light = fitChat(chatOf(single))
  assert.ok(jsonBytes(light) <= 500_000)
  assert.equal(light.turns[0]!.answer!.text, 'respuesta')
}

function merge() {
  const base = chatOf(turnOf('a', 'A'))
  const left = { ...base, turns: [...base.turns, turnOf('b', 'B')], updatedAt: tick() }
  const right = { ...base, turns: [...base.turns, turnOf('c', 'C')], title: 'Nombre', renamedAt: tick(), updatedAt: tick() }
  const one = mergeChats(left, right)
  assert.deepEqual(one.turns.map(t => t.question), ['a', 'b', 'c'])
  assert.equal(one.title, 'Nombre')
  assert.ok(sameChat(one, mergeChats(right, left)), 'el orden no puede cambiar el resultado')
}

function model() {
  const trace = [
    { role: 'assistant' as const, content: null, tool_calls: [{ id: '1', function: { name: 'a', arguments: '{}' }, extra_content: { google: { thought_signature: 'f' } } }] },
    { role: 'tool' as const, tool_call_id: '1', content: 'dato' },
    { role: 'assistant' as const, content: 'R' },
  ]
  const turn = turnOf('p', 'R')
  turn.answer!.trace = trace
  assert.ok(JSON.stringify(modelHistory([turn], 'puter:a', 10_000)).includes('thought_signature'))
  assert.ok(!JSON.stringify(modelHistory([turn], 'groq:b', 10_000)).includes('thought_signature'), 'una firma es de su modelo')
  assert.deepEqual(modelHistory([turnOf('sin respuesta')], 'x', 10_000), [])
  // Sin lugar para el resultado, el turno viaja como pregunta y respuesta.
  assert.equal(modelHistory([turn], 'puter:a', 150).length, 2)
  assert.equal(staleNote([turn], clock + 1000), '')
  assert.match(staleNote([turn], clock + 86_400_000), /Look the data up again/)

  assert.ok(isImageData('data:image/webp;base64,AAAA'))
  assert.ok(!isImageData('data:image/svg+xml;base64,AAAA'))
  assert.equal(keptImages([{ images: Array.from({ length: 80 }, (_, i) => `i${i}`), usedAt: 1 }]).size, 60)
  const pictured = { ...turnOf('p', 'r'), images: ['1', '2', '3', '4', '5'].map(id => ({ id, width: 1, height: 1 })) }
  assert.deepEqual(imagesToResend([pictured], 2), ['5', '4'])
}

/** Una cuenta de mentira, con la misma regla que el servidor. */
function fakeAccount() {
  const rows = new Map<string, { chat: AssistantChat, rev: number }>()
  const gone = new Map<string, number>()
  const images = new Map<string, string>()
  const api: ChatApi = {
    list: async () => [...rows.values()].map(({ chat, rev }): RemoteSummary => ({ ...summaryOf(chat), rev })),
    get: async (_owner, id) => rows.get(id) ?? null,
    put: async (_owner, chat) => {
      if (gone.has(chat.id)) return { goneAt: gone.get(chat.id)! }
      const mine = rows.get(chat.id)
      const merged = mine ? mergeChats(mine.chat, chat) : chat
      const rev = (mine?.rev ?? 0) + 1
      rows.set(chat.id, { chat: merged, rev })
      return sameChat(merged, chat) ? { rev } : { rev, chat: merged }
    },
    remove: async (_owner, id) => {
      rows.delete(id)
      gone.set(id, clock)
    },
    clear: async () => rows.clear(),
    image: async (_owner, id) => images.get(id) ?? null,
    putImage: async (_owner, id, data) => images.set(id, data),
  }
  return { api, rows, gone, images }
}

async function sync() {
  const account = fakeAccount()
  const now = () => clock
  const phone = createAssistantChats({ store: memoryChatStore(), api: account.api, now })
  const laptop = createAssistantChats({ store: memoryChatStore(), api: account.api, now })

  // Sin cuenta: queda en este navegador y no viaja nada.
  await phone.setOwner('')
  const first = (await phone.save(chatOf(turnOf('uno', '1'))))!
  await phone.upload(first.id)
  assert.equal(account.rows.size, 0)
  assert.equal(phone.home.value, 'nowhere', 'la memoria no es un lugar que dure')

  // Al conectar, lo de este navegador se suma a la cuenta y el otro aparato lo ve.
  await phone.setOwner('u')
  assert.equal(account.rows.size, 1)
  await laptop.setOwner('u')
  assert.deepEqual(laptop.chats.value.map(c => c.id), [first.id])
  const there = (await laptop.open(first.id))!
  assert.equal(there.turns[0]!.answer!.text, '1')

  // Los dos siguen la misma charla. No se pierde ningún turno.
  await phone.save({ ...first, turns: [...first.turns, turnOf('dos', '2')], updatedAt: tick() })
  await laptop.save({ ...there, turns: [...there.turns, turnOf('tres', '3')], updatedAt: tick() })
  await phone.upload(first.id)
  await laptop.upload(first.id)
  await phone.sync()
  assert.deepEqual((await phone.open(first.id))!.turns.map(t => t.question), ['uno', 'dos', 'tres'])

  await phone.rename(first.id, '  Mi charla  ')
  await laptop.sync()
  assert.equal(laptop.chats.value[0]!.title, 'Mi charla')

  // Borrar se deshace. Confirmado, se va también del otro aparato.
  const removed = await phone.remove(first.id)
  assert.equal(phone.chats.value.length, 0)
  await removed.undo()
  assert.equal(phone.chats.value.length, 1)
  await (await phone.remove(first.id)).commit()
  assert.equal(account.rows.size, 0)
  await laptop.sync()
  assert.equal(laptop.chats.value.length, 0)

  // Desconectar saca las charlas de la cuenta de este navegador, y no de la cuenta.
  const kept = (await phone.save(chatOf(turnOf('queda', 'sí'))))!
  await phone.upload(kept.id)
  await phone.setOwner('')
  assert.equal(phone.chats.value.length, 0)
  assert.equal(account.rows.size, 1)

  // Una charla que la cuenta rechaza no frena a las demás, y sigue en este navegador.
  const strict = fakeAccount()
  const put = strict.api.put
  const tries: string[] = []
  strict.api.put = async (owner, chat) => {
    tries.push(chat.title)
    if (chat.title === 'pesada') throw Object.assign(new Error('413'), { statusCode: 413 })
    if (chat.title === 'sin cupo') throw Object.assign(new Error('429'), { statusCode: 429 })
    return put(owner, chat)
  }
  const tablet = createAssistantChats({ store: memoryChatStore(), api: strict.api, now })
  await tablet.setOwner('')
  for (const title of ['pesada', 'liviana', 'otra']) await tablet.save(chatOf(turnOf(title, 'x')))
  await tablet.setOwner('u')
  assert.equal(strict.rows.size, 2)
  assert.equal(tablet.chats.value.length, 3)
  // Sin cupo fallarían todas: la vuelta termina ahí.
  const other = createAssistantChats({ store: memoryChatStore(), api: strict.api, now })
  await other.setOwner('')
  tries.length = 0
  for (const title of ['sin cupo', 'sin cupo']) await other.save(chatOf(turnOf(title, 'x')))
  await other.setOwner('u')
  assert.equal(tries.length, 1)

  // El tope y la edad se cumplen solos.
  const full = createAssistantChats({ store: memoryChatStore(), api: account.api, now })
  await full.setOwner('')
  for (let i = 0; i < MAX_CHATS + 3; i++) await full.save(chatOf(turnOf(`n${i}`, 'x')))
  assert.equal(full.chats.value.length, MAX_CHATS)
  clock += CHAT_MAX_AGE_MS + 1
  await full.save(chatOf(turnOf('nueva', 'x')))
  assert.equal(full.chats.value.length, 1)
}

async function main() {
  shape()
  merge()
  model()
  await sync()
  console.log('assistant-chats: ok')
}
main().catch((error) => {
  console.error(error)
  process.exit(1)
})
