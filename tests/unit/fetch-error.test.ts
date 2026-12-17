import assert from 'node:assert/strict'
import { detailFetchStatus, fetchErrorStatus } from '../../app/utils/fetch-error'

// El código sale de `statusCode` o, si falta, de `response.status`.
assert.equal(fetchErrorStatus({ statusCode: 503 }), 503, 'statusCode')
assert.equal(fetchErrorStatus({ response: { status: 502 } }), 502, 'response.status')
assert.equal(fetchErrorStatus(new Error('timeout')), 0, 'sin código → 0')
assert.equal(fetchErrorStatus(null), 0, 'sin error → 0')

// 404 sólo cuando la API lo dice, o cuando contestó bien sin dato.
assert.equal(detailFetchStatus({ statusCode: 404 }, false), 404, 'la API dijo 404')
assert.equal(detailFetchStatus(null, false), 404, 'respuesta vacía → 404')

// Un fallo transitorio NUNCA es 404: el rastreador sacaría del índice una página que existe.
assert.equal(detailFetchStatus({ statusCode: 503 }, false), 503, '503 sigue siendo 503')
assert.equal(detailFetchStatus({ statusCode: 500 }, false), 500, '500 sigue siendo 500')
assert.equal(detailFetchStatus(new Error('timeout'), false), 503, 'sin código → 503')
assert.equal(detailFetchStatus({ statusCode: 429 }, false), 429, '429 se conserva')

// Con dato y sin error, la página sigue.
assert.equal(detailFetchStatus(null, true), null, 'con dato → null')

console.log('fetch-error.test OK')
