import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { detailFetchStatus, fetchErrorStatus, serverReason, throwDetailFetchError, throwIfTransientFetchError } from '../../app/utils/fetch-error'

// En Nuxt `createError` es un auto-import. Acá alcanza con un doble que devuelve lo que recibe.
;(globalThis as { createError?: unknown }).createError = (opts: { statusCode: number }) => Object.assign(new Error('h3'), opts)

function thrownStatus(fn: () => void): number | null {
  try {
    fn()
    return null
  }
  catch (e) {
    return (e as { statusCode: number }).statusCode
  }
}

// El código sale de `statusCode` o, si falta, de `response.status`.
assert.equal(fetchErrorStatus({ statusCode: 503 }), 503, 'statusCode')
assert.equal(fetchErrorStatus({ response: { status: 502 } }), 502, 'response.status')
assert.equal(fetchErrorStatus(new Error('timeout')), 0, 'sin código → 0')
assert.equal(fetchErrorStatus(null), 0, 'sin error → 0')

// El motivo del servidor, o vacío para que la página ponga el suyo.
assert.equal(serverReason({ data: { statusMessage: 'Alcanzaste el máximo' } }), 'Alcanzaste el máximo')
assert.equal(serverReason({ statusMessage: 'Bad Gateway' }), '', 'el texto genérico de HTTP no es un motivo')
assert.equal(serverReason(null), '')

// 404 sólo cuando la API lo dice, o cuando contestó bien sin dato.
assert.equal(detailFetchStatus({ statusCode: 404 }, false), 404, 'la API dijo 404')
assert.equal(detailFetchStatus({ statusCode: 400 }, false), 404, 'identificador mal formado → 404')
assert.equal(detailFetchStatus(null, false), 404, 'respuesta vacía → 404')

// Un fallo transitorio NUNCA es 404: el rastreador sacaría del índice una página que existe.
assert.equal(detailFetchStatus({ statusCode: 503 }, false), 503, '503 sigue siendo 503')
assert.equal(detailFetchStatus({ statusCode: 500 }, false), 500, '500 sigue siendo 500')
assert.equal(detailFetchStatus(new Error('timeout'), false), 503, 'sin código → 503')
assert.equal(detailFetchStatus({ statusCode: 429 }, false), 429, '429 se conserva')

// Con dato y sin error, la página sigue.
assert.equal(detailFetchStatus(null, true), null, 'con dato → null')

// La página con panel propio de «no encontrado» corta sólo en fallos transitorios.
assert.equal(thrownStatus(() => throwIfTransientFetchError({ statusCode: 503 })), 503, 'corta 503')
assert.equal(thrownStatus(() => throwIfTransientFetchError(new Error('timeout'))), 503, 'corta timeout como 503')
assert.equal(thrownStatus(() => throwIfTransientFetchError({ statusCode: 404 })), null, 'el 404 lo muestra la página')
assert.equal(thrownStatus(() => throwIfTransientFetchError(null)), null, 'sin error sigue')

// La página sin panel propio corta en los dos casos, cada uno con su código.
assert.equal(thrownStatus(() => throwDetailFetchError({ statusCode: 502 }, false, 'x')), 502, '502 sigue siendo 502')
assert.equal(thrownStatus(() => throwDetailFetchError({ statusCode: 404 }, false, 'x')), 404, '404 de la API')
assert.equal(thrownStatus(() => throwDetailFetchError(null, false, 'x')), 404, 'sin dato → 404')
assert.equal(thrownStatus(() => throwDetailFetchError(null, true, 'x')), null, 'con dato sigue')

// Una página que se marca `noindex` cuando le falta el dato primero corta la falla transitoria.
// Hasta el 25-12-2026 una ficha de caso contestaba 200 + noindex + «no encontramos esa ficha».
const PAGES = join(__dirname, '../../app/pages')
const noindexOnMissing = globSync('**/*.vue', { cwd: PAGES })
  .map(file => ({ file, source: readFileSync(join(PAGES, file), 'utf8') }))
  .filter(({ source }) => /^\s*noindex: (?:!\w+|notFound)\.value/m.test(source))
assert.ok(noindexOnMissing.length >= 9, 'el patrón encuentra las fichas de casos, temas, llamados, años, curros y recopilatorios')
for (const { file, source } of noindexOnMissing) {
  // La ficha de artículo muestra su propio panel de «probá de nuevo» y contesta 503.
  assert.match(source, /^throwIfTransientFetchError\(\w*[eE]rror\.value\)$|loadError\.value\) setResponseStatus\(event, 503\)/m, `${file}: una falla transitoria la saca de Google`)
}

// El resumen del pliego sale en el HTML. Dentro de <ClientOnly> ningún buscador lo leía.
const callPage = readFileSync(join(PAGES, 'llamados/[compraId].vue'), 'utf8')
assert.match(callPage, /<PliegoSummary/)
assert.doesNotMatch(callPage, /<ClientOnly>\s*<PliegoSummary/, 'el resumen del pliego va en el HTML del servidor')

console.log('fetch-error.test OK')
