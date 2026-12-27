/**
 * Las conversaciones del asistente en la cuenta, contra un Mongo de verdad y descartable.
 *
 *   docker run -d --rm --name chats-mongo -p 127.0.0.1:37999:27017 mongo:7
 *   TEST_MONGO_URI=mongodb://127.0.0.1:37999 npx tsx tests/integration/test-assistant-chats.ts
 *
 * CUIDADO: borra la base `assistant_chats_test`. No lee `MONGODB_URI`, porque `.env` apunta a producción.
 */
import assert from 'node:assert/strict'
import { mongoose } from '../../shared/connection/database'
import { AssistantChatModel } from '../../shared/models/assistant_chat'
import { AssistantImageModel } from '../../shared/models/assistant_image'
import { deleteAllChats, deleteChat, listChats, readAccountChat, readImage, writeChat, writeImage } from '../../app/server/utils/assistant-chats'
import { CHAT_VERSION, MAX_CHATS, newChatId, readChat } from '../../app/utils/assistant/chats'

const DATABASE = 'assistant_chats_test'
const uri = process.env.TEST_MONGO_URI ?? ''
if (!/^mongodb:\/\/(?:127\.0\.0\.1|localhost):\d+$/.test(uri)) throw new Error('TEST_MONGO_URI tiene que ser un Mongo local, sin base')

const PNG = `data:image/png;base64,${Buffer.from([0x89, 0x50, 0x4E, 0x47, 1, 2, 3, 4]).toString('base64')}`
const chatOf = (id: string, at: number, questions: string[], images?: string[]) => {
  const chat = readChat({
    v: CHAT_VERSION, id, title: `Charla ${questions[0]}`, renamedAt: 0, createdAt: at, updatedAt: at + questions.length,
    turns: questions.map((question, i) => ({ id: `${id.slice(0, 20)}t${question}`, askedAt: at + i, at: at + i, question, answer: { text: `R ${question}`, at: at + i, model: 'puter:a' }, ...(images && i === 0 ? { images: images.map(image => ({ id: image, width: 10, height: 10 })) } : {}) })),
  }, Date.now())
  assert.ok(chat, 'la charla de prueba es válida')
  return chat
}

async function main() {
  await mongoose.connect(uri, { dbName: DATABASE, serverSelectionTimeoutMS: 15000 })
  assert.equal(mongoose.connection.name, DATABASE)
  await mongoose.connection.dropDatabase()
  await Promise.all([AssistantChatModel.createIndexes(), AssistantImageModel.createIndexes()])
  const now = Date.now() - 60_000

  // Guardar, listar, leer. Otra persona no ve nada.
  const id = newChatId()
  const picture = newChatId()
  assert.deepEqual(await writeChat('ana', chatOf(id, now, ['uno'], [picture])), { rev: 1 })
  assert.equal((await listChats('ana')).length, 1)
  assert.deepEqual(await listChats('beto'), [])
  assert.equal(await readAccountChat('beto', id), null)
  assert.equal((await readAccountChat('ana', id))!.chat.turns[0]!.question, 'uno')

  // Una imagen entra sólo si la nombra una charla de esa cuenta.
  await writeImage('ana', picture, PNG)
  assert.equal(await readImage('ana', picture), PNG)
  assert.equal(await readImage('beto', picture), null)
  await assert.rejects(writeImage('beto', picture, PNG), /Ninguna conversación/)
  await assert.rejects(writeImage('ana', picture, 'data:image/png;base64,AAAA'), /no es válida/)

  // Dos aparatos a la vez: quedan las dos preguntas.
  const [left, right] = [chatOf(id, now, ['uno', 'dos'], [picture]), chatOf(id, now, ['uno', 'tres'], [picture])]
  await Promise.all([writeChat('ana', left), writeChat('ana', right)])
  assert.deepEqual((await readAccountChat('ana', id))!.chat.turns.map(turn => turn.question).sort(), ['dos', 'tres', 'uno'])

  // Borrada: la imagen se va, y otro aparato no la revive.
  await deleteChat('ana', id)
  assert.equal(await readImage('ana', picture), null)
  assert.ok('goneAt' in await writeChat('ana', left))
  assert.deepEqual(await listChats('ana'), [])
  assert.equal((await AssistantChatModel.findOne({ userId: 'ana', chatId: id }).lean())!.body, '', 'no queda el texto')

  // Una cuenta llena suelta la más vieja, y nunca pasa del tope.
  for (let i = 0; i < MAX_CHATS + 2; i++) await writeChat('ana', chatOf(newChatId(), now + i * 10, [`p${i}`]))
  const full = await listChats('ana')
  assert.equal(full.length, MAX_CHATS)
  assert.ok(!full.some(chat => chat.title === 'Charla p0'))

  await writeChat('beto', chatOf(newChatId(), now, ['ajena']))
  await deleteAllChats('ana')
  assert.deepEqual([(await listChats('ana')).length, (await listChats('beto')).length], [0, 1])

  await mongoose.connection.dropDatabase()
  await mongoose.disconnect()
  console.log('assistant-chats (integración): ok')
}
main().then(() => process.exit(0), (error) => {
  console.error(error)
  process.exit(1)
})
