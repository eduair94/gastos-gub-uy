import assert from 'node:assert/strict'
import { decodeCursor, encodeCursor, FIRST_ID, parseSince } from '../../app/server/utils/cursor'

const c = { t: 1721000000000, id: '6894de0cfbc85dc56b8ca856' }
const s = encodeCursor(c)
assert.deepEqual(decodeCursor(s), c, 'round-trips')
assert.equal(decodeCursor('!!not-base64!!'), null, 'malformed → null')
const raw = (text: string) => Buffer.from(text, 'utf8').toString('base64url')
assert.equal(decodeCursor(raw('nope')), null, 'no colon → null')
assert.equal(decodeCursor(raw('abc:')), null, 'non-numeric t → null')
assert.equal(decodeCursor(raw('1:a:b:c')), null, 'an id that is not an ObjectId → null')

// `since` acepta un cursor o una fecha. Un valor ilegible es un 400: antes daba la primera página.
assert.equal(parseSince(undefined), null)
assert.equal(parseSince(''), null)
assert.deepEqual(parseSince(s), c)
assert.deepEqual(parseSince('2026-07-01'), { t: Date.UTC(2026, 6, 1), id: FIRST_ID })
assert.deepEqual(parseSince('2026-07-01T12:00:00-03:00'), { t: Date.UTC(2026, 6, 1, 15), id: FIRST_ID })
assert.deepEqual(parseSince('2026-07-01T12:00'), { t: Date.UTC(2026, 6, 1, 12), id: FIRST_ID }, 'sin huso es UTC')
for (const bad of ['ayer', '2200-01-01', '2026', '2026-13-45', '!!not-base64!!', raw('1:$ne'), ['2026-07-01', '2026-07-02'], { $gt: '' }]) {
  assert.throws(() => parseSince(bad), (error: { statusCode?: number }) => error.statusCode === 400, JSON.stringify(bad))
}

console.log('cursor.test OK')
