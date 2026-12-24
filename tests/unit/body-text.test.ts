/**
 * Un operador de Mongo en un cuerpo JSON no llega a la base.
 *
 * El 24-12-2026 `POST /api/unsubscribe {"token":{"$ne":null}}` daba de baja a la primera cuenta que
 * encontraba. `push/subscribe` aceptaba lo mismo en `endpoint`.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { createApp, defineEventHandler, toNodeListener } from '../../app/node_modules/h3'
import { bodyText, unsubscribeTokenFrom } from '../../app/server/utils/body-text'

for (const bad of [{ $ne: null }, { $regex: '.*' }, ['a'], 1, true, null, undefined]) assert.equal(bodyText(bad), '')
assert.equal(bodyText('abc'), 'abc')

async function main() {
  const app = createApp()
  app.use(defineEventHandler(async event => ({ token: await unsubscribeTokenFrom(event) })))
  const server = createServer(toNodeListener(app)).listen(0, '127.0.0.1')
  await new Promise(resolve => server.once('listening', resolve))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`
  const ask = async (query: string, body?: string) => {
    const res = await fetch(base + query, { method: 'POST', headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body }) })
    return ((await res.json()) as { token: string }).token
  }
  try {
    assert.equal(await ask('', '{"token":{"$ne":null}}'), '', 'un operador no es un token')
    assert.equal(await ask('', '{"token":["a"]}'), '')
    assert.equal(await ask('', '{'), '', 'un cuerpo roto no tira')
    assert.equal(await ask(''), '')
    assert.equal(await ask('', '{"token":"abc"}'), 'abc')
    // La baja de un clic del correo manda el token en la URL y otro cuerpo.
    assert.equal(await ask('?token=url', '{"List-Unsubscribe":"One-Click"}'), 'url')
    assert.equal(await ask('?token=a&token=b'), '', 'un token repetido no vale')
  }
  finally {
    server.close()
  }

  const API = join(__dirname, '../../app/server/api')
  for (const f of ['unsubscribe.post.ts', 'campaign/unsubscribe.post.ts', 'newsletter/unsubscribe.post.ts']) {
    assert.ok(readFileSync(join(API, f), 'utf8').includes('unsubscribeTokenFrom(event)'), `${f} valida el token`)
  }
  console.log('body-text: OK')
}

void main().catch((error) => {
  console.error(error)
  process.exit(1)
})
