/**
 * Reglas del reporte de errores a Sentry (app/utils/error-reporting.ts).
 * Corré: npx tsx tests/unit/test-error-reporting.ts
 */
import assert from 'node:assert/strict'
import {
  budgetKey,
  createEventBudget,
  errorStatus,
  isAutomatedBrowser,
  isProductionHost,
  reportPath,
  rootError,
  scrubEvent,
  scrubText,
  shouldReportBrowserError,
  shouldReportServerError,
} from '../../app/utils/error-reporting'

let passed = 0
function check(name: string, run: () => void) {
  run()
  passed += 1
  console.log(`✓ ${name}`)
}

const http = (statusCode: number, message = 'x', cause?: unknown) =>
  Object.assign(new Error(message, cause ? { cause } : undefined), { statusCode })

check('scrubText borra credenciales, búsquedas, correos y tokens', () => {
  const mongo = scrubText('connect mongodb://user:clave@10.0.0.1:27017/db?authSource=admin failed')
  assert.equal(mongo, 'connect [uri] failed')
  assert.ok(!scrubText('https://user:clave@host.uy/x').includes('clave'))
  assert.equal(scrubText('[GET] "/api/contracts?search=juan%20perez&page=2": 500'), '[GET] "/api/contracts": 500')
  assert.equal(scrubText('correo ana.perez+x@mail.com.uy malo'), 'correo [correo] malo')
  assert.equal(scrubText('ana%40mail.com'), '[correo]')
  assert.ok(!scrubText('Authorization: Bearer abc.def').includes('abc'))
  assert.ok(!scrubText('key gk_live_a1b2c3').includes('a1b2c3'))
  assert.ok(!scrubText(`token ${'a1'.repeat(20)}`).includes('a1a1'))
})

check('scrubText respeta un mensaje común y corta uno largo', () => {
  const common = 'Cannot read properties of undefined (reading \'name\')'
  assert.equal(scrubText(common), common)
  assert.equal(scrubText('x '.repeat(2000)).length, 500)
  assert.equal(scrubText(undefined), '')
})

check('reportPath conserva la ruta pública y quita los parámetros', () => {
  assert.equal(reportPath('/contracts/adjudicacion-1125111?q=x#y'), '/contracts/adjudicacion-1125111')
  assert.equal(reportPath('https://conlatuya.checkleaked.cc/blog/una-nota-larga-con-2026-en-el-medio-y-mas'), '/blog/una-nota-larga-con-2026-en-el-medio-y-mas')
  assert.equal(reportPath(undefined), '/')
})

check('rootError llega a la causa original y no entra en bucle', () => {
  const original = new TypeError('original')
  assert.equal(rootError(http(500, 'Failed', new Error('medio', { cause: original }))), original)
  const loop = new Error('a') as Error & { cause?: unknown }
  loop.cause = loop
  assert.equal(rootError(loop), loop)
  // h3 guarda el objeto de entrada como causa cuando nadie pasa una.
  const plain = Object.assign(new Error('Failed'), { cause: { statusCode: 500 } })
  assert.equal(rootError(plain), plain)
  assert.equal(rootError(null), null)
})

check('Nitro reporta fallas y calla los rechazos', () => {
  assert.equal(errorStatus({ status: 502 }), 502)
  assert.equal(errorStatus({ status: 'pending' }), undefined)
  assert.equal(shouldReportServerError(http(404)), false)
  assert.equal(shouldReportServerError(http(429)), false)
  assert.equal(shouldReportServerError(http(500)), true)
  assert.equal(shouldReportServerError(http(503, 'Database connection not ready')), true)
  assert.equal(shouldReportServerError(http(503, 'Another export is already running; retry shortly')), false)
  assert.equal(shouldReportServerError(http(503, 'El enlace lo manda Firebase')), false, 'un tope de correos')
  assert.equal(shouldReportServerError(http(503, 'El correo no está disponible.')), true, 'falta la clave de Resend')
  assert.equal(shouldReportServerError(new Error('sin código')), true)
  // GASTOS-GUB-W: el visitante cerró la página mientras subía el pedido. Otro corte sí se reporta.
  const reset = (message: string) => Object.assign(new Error(message), { code: 'ECONNRESET' })
  assert.equal(shouldReportServerError(reset('aborted'), false), false)
  assert.equal(shouldReportServerError(http(500, 'envuelto', reset('aborted')), false), false)
  assert.equal(shouldReportServerError(reset('aborted'), true), true, 'el pedido llegó entero: se cortó otro servidor')
  assert.equal(shouldReportServerError(reset('read ECONNRESET'), false), true)
  assert.equal(shouldReportServerError(new Error('aborted'), false), true)
})

check('el navegador calla la red, los chunks viejos y lo que ya vio Nitro', () => {
  assert.equal(shouldReportBrowserError(new TypeError('x is not a function')), true)
  assert.equal(shouldReportBrowserError(http(500, 'envuelto', new TypeError('real'))), true)
  assert.equal(shouldReportBrowserError(http(500)), false)
  assert.equal(shouldReportBrowserError(new TypeError('Failed to fetch')), false)
  assert.equal(shouldReportBrowserError(new Error('[GET] "/api/x": <no response> Load failed')), false)
  assert.equal(shouldReportBrowserError(new TypeError('Failed to fetch dynamically imported module: /_nuxt/a.js')), false)
  assert.equal(shouldReportBrowserError(new DOMException('The user aborted a request.', 'AbortError')), false)
  assert.equal(shouldReportBrowserError('Script error.'), false)
  // GASTOS-GUB-P: un script ajeno que lee los JSON-LD de la página. El mismo error en otro campo sí se reporta.
  assert.equal(shouldReportBrowserError(new TypeError('undefined is not an object (evaluating \'r["@context"].toLowerCase\')')), false)
  assert.equal(shouldReportBrowserError(new TypeError('undefined is not an object (evaluating \'r.name.toLowerCase\')')), true)
  assert.equal(shouldReportBrowserError(undefined), false)
})

check('isAutomatedBrowser separa robots de teléfonos', () => {
  assert.equal(isAutomatedBrowser({ userAgent: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' }), true)
  assert.equal(isAutomatedBrowser({ userAgent: 'Mozilla/5.0 Chrome/140', webdriver: true }), true)
  assert.equal(isAutomatedBrowser({ userAgent: 'Mozilla/5.0 (Linux; Android 11; CUBOT X30) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36' }), false)
})

check('scrubEvent deja pasar sólo los campos permitidos', () => {
  const clean = scrubEvent({
    event_id: '1',
    release: 'abc',
    tags: { path: '/x' },
    user: { ip_address: '1.2.3.4' },
    request: { headers: { cookie: 'sesion' } },
    breadcrumbs: [{ message: 'secreto' }],
    extra: { a: 1 },
    exception: {
      values: [{
        type: 'Error',
        value: 'falló ana@mail.com',
        mechanism: { type: 'generic', handled: true, data: { a: 1 } },
        stacktrace: { frames: [{ filename: 'https://h/_nuxt/a.js?v=1', lineno: 3, vars: { clave: 'x' }, context_line: 'x' }] },
      }],
    },
  } as Parameters<typeof scrubEvent>[0])
  assert.deepEqual(
    Object.keys(clean).filter(key => clean[key as keyof typeof clean] !== undefined).sort(),
    ['event_id', 'exception', 'release', 'tags'],
  )
  const [value] = clean.exception!.values!
  assert.equal(value!.value, 'falló [correo]')
  assert.deepEqual(value!.mechanism, { type: 'generic', handled: true })
  assert.equal(value!.stacktrace!.frames![0]!.filename, 'https://h/_nuxt/a.js')
  assert.ok(!('vars' in value!.stacktrace!.frames![0]!))
})

check('el tope corta por falla, corta en total y se renueva', () => {
  let clock = 0
  const allow = createEventBudget({ total: 3, perKey: 2, windowMs: 100, now: () => clock })
  assert.deepEqual([allow('a'), allow('a'), allow('a'), allow('b'), allow('c')], [true, true, false, true, false])
  clock = 100
  assert.equal(allow('a'), true)
  const visit = createEventBudget({ total: 1, perKey: 1, windowMs: Number.POSITIVE_INFINITY })
  assert.deepEqual([visit('a'), visit('b')], [true, false])
})

check('budgetKey junta la misma falla con números distintos', () => {
  const event = (value: string) => ({ exception: { values: [{ type: 'Error', value }] } })
  assert.equal(budgetKey(event('id 12 no existe')), budgetKey(event('id 998 no existe')))
  assert.notEqual(budgetKey(event('a')), budgetKey(event('b')))
})

check('un build de prueba en Windows no reporta, y producción sí', () => {
  assert.equal(isProductionHost('win32'), false)
  assert.equal(isProductionHost('linux'), true)
})

console.log(`\n${passed} pruebas en verde`)
