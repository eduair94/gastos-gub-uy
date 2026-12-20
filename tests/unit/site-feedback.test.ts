/**
 * El buzón del sitio: validación compartida (shared/feedback/site-feedback.ts) y el núcleo de la ruta
 * (app/server/utils/site-feedback.ts) con dobles en lugar de Mongo y Resend.
 */
import assert from 'node:assert/strict'
import {
  cleanPath,
  feedbackEmail,
  isTicketId,
  kindFromHash,
  looksAutomated,
  makeTicketId,
  MESSAGE_MAX,
  sanitizeFeedback,
} from '../../shared/feedback/site-feedback'
import {
  createFeedbackLimits,
  FixedWindow,
  submitSiteFeedback,
  type FeedbackDeps,
  type StoredFeedback,
} from '../../app/server/utils/site-feedback'
import type { MailMessage, MailResult } from '../../src/services/mailer'

// ── Validación compartida ───────────────────────────────────────────────
{
  const ok = sanitizeFeedback({ kind: 'suggestion', message: 'Un filtro por departamento', path: '/contracts' })
  assert.ok('record' in ok, 'sugerencia válida')
  if ('record' in ok) {
    assert.equal(ok.record.kind, 'suggestion')
    assert.equal(ok.record.email, null)
    assert.equal(ok.record.tech, null, 'una sugerencia nunca lleva datos técnicos')
    assert.equal(ok.record.locale, 'es')
  }

  const bug = sanitizeFeedback({
    kind: 'bug',
    message: 'El botón Exportar no descarga nada',
    email: '  Persona@Example.COM ',
    path: '/suppliers/123?search=099123456#top',
    locale: 'en',
    includeTech: true,
    tech: { viewport: '390x844', screen: '1170x2532', language: 'es-UY', theme: 'dark', cookie: 'x=1' },
  })
  assert.ok('record' in bug, 'error válido')
  if ('record' in bug) {
    assert.equal(bug.record.email, 'persona@example.com')
    assert.equal(bug.record.path, '/suppliers/123', 'la ruta pierde la búsqueda y el hash')
    assert.equal(bug.record.locale, 'en')
    assert.deepEqual(bug.record.tech, { viewport: '390x844', screen: '1170x2532', language: 'es-UY', theme: 'dark' },
      'sólo los campos técnicos conocidos')
  }

  const noTech = sanitizeFeedback({ kind: 'bug', message: 'El mapa no carga en mi teléfono', includeTech: false, tech: { viewport: '1x1' } })
  assert.ok('record' in noTech && noTech.record.tech === null, 'casilla desmarcada = sin datos técnicos')

  const badTech = sanitizeFeedback({ kind: 'bug', message: 'El mapa no carga en mi teléfono', includeTech: true, tech: { viewport: '<script>', language: 'x'.repeat(40), theme: 'blue' } })
  assert.ok('record' in badTech)
  if ('record' in badTech) assert.deepEqual(badTech.record.tech, { viewport: null, screen: null, language: null, theme: null })

  assert.deepEqual(sanitizeFeedback({ kind: 'bug', message: 'corto' }), { error: 'message_short' })
  assert.deepEqual(sanitizeFeedback({ kind: 'bug', message: '          ' }), { error: 'message_short' }, 'espacios no cuentan')
  assert.deepEqual(sanitizeFeedback({ kind: 'bug', message: 'x'.repeat(MESSAGE_MAX + 1) }), { error: 'message_long' })
  assert.deepEqual(sanitizeFeedback({ kind: 'praise', message: 'Me gusta mucho el sitio' }), { error: 'kind' })
  assert.deepEqual(sanitizeFeedback({ kind: { $ne: 1 }, message: 'Me gusta mucho el sitio' }), { error: 'kind' }, 'un objeto no es un tipo')
  assert.deepEqual(sanitizeFeedback({ kind: 'suggestion', message: 'Un filtro por departamento', email: 'no-es-correo' }), { error: 'email' })
  assert.deepEqual(sanitizeFeedback({ kind: 'suggestion', message: 'Un filtro por departamento', email: 'a@b.c<script>' }), { error: 'email' })

  assert.equal(cleanPath('/a/b?x=1#y'), '/a/b')
  assert.equal(cleanPath('//evil.example/x'), '/', 'una ruta de protocolo relativo no pasa')
  assert.equal(cleanPath('https://evil.example/'), '/')
  assert.equal(cleanPath('/con espacio'), '/')
  assert.equal(cleanPath(undefined), '/')

  assert.equal(kindFromHash('#sugerencia'), 'suggestion')
  assert.equal(kindFromHash('#reportar-error'), 'bug')
  assert.equal(kindFromHash('#otra-cosa'), null)
  assert.equal(kindFromHash(''), null)

  const id = makeTicketId('bug', new Uint8Array([0, 1, 31, 32, 255]))
  assert.equal(id, 'BUG-01Z0Z')
  assert.ok(isTicketId(id))
  assert.ok(isTicketId(makeTicketId('suggestion', new Uint8Array([8, 9, 10, 11, 12]))))
  assert.ok(!isTicketId('SUG-ILOU0'), 'el alfabeto excluye I, L, O y U')

  assert.equal(looksAutomated({ website: 'http://spam', fillMs: 9000 }), true, 'trampa completa')
  assert.equal(looksAutomated({ website: '', fillMs: 500 }), true, 'menos de 2 s')
  assert.equal(looksAutomated({ website: '' }), true, 'sin tiempo = programa')
  assert.equal(looksAutomated({ website: '', fillMs: 4000 }), false)
}

// ── El correo escapa el texto de afuera ─────────────────────────────────
{
  const res = sanitizeFeedback({ kind: 'bug', message: '<img src=x onerror=alert(1)> no anda\nsegunda línea', email: 'p@example.com', includeTech: true, tech: { viewport: '390x844' } })
  assert.ok('record' in res)
  if ('record' in res) {
    const mail = feedbackEmail(res.record, { ticketId: 'BUG-ABCDE', siteUrl: 'https://conlatuya.checkleaked.cc/', at: new Date('2026-12-20T12:00:00Z'), appVersion: 'abc1234', userAgent: 'UA/1' })
    assert.ok(mail.subject.startsWith('[BUG-ABCDE] Con la tuya: '), mail.subject)
    assert.ok(!mail.subject.includes('\n'), 'el asunto es una línea')
    assert.ok(!mail.html.includes('<img'), 'el HTML escapa el mensaje')
    assert.ok(mail.html.includes('&lt;img'), 'el mensaje aparece escapado')
    assert.ok(mail.text.includes('Página: https://conlatuya.checkleaked.cc/'), 'la URL de la página no duplica la barra')
    assert.ok(mail.text.includes('Versión del sitio: abc1234'))
    assert.ok(mail.text.includes('Navegador: UA/1'))
  }
}

// ── El núcleo de la ruta ────────────────────────────────────────────────
function harness(opts: { mailFails?: 'throw' | 'error', noMailer?: boolean, duplicateOnce?: boolean } = {}) {
  const stored: StoredFeedback[] = []
  const marks: Array<{ ticketId: string, ok: boolean }> = []
  const sent: MailMessage[] = []
  let duplicate = opts.duplicateOnce ?? false
  let seed = 0
  const deps: FeedbackDeps = {
    async store(doc) {
      if (duplicate) {
        duplicate = false
        throw Object.assign(new Error('E11000'), { code: 11000 })
      }
      stored.push({ ...doc })
    },
    async markEmailed(ticketId, result: MailResult) { marks.push({ ticketId, ok: result.ok }) },
    mailer: opts.noMailer
      ? null
      : {
          async send(msg) {
            sent.push(msg)
            if (opts.mailFails === 'throw') throw new Error('smtp down')
            if (opts.mailFails === 'error') return { ok: false, error: '422 domain' }
            return { ok: true, id: 'm1' }
          },
        },
    to: 'equipo@example.com',
    siteUrl: 'https://conlatuya.checkleaked.cc',
    appVersion: 'abc1234',
    limits: createFeedbackLimits(),
    now: () => new Date('2026-12-20T12:00:00Z'),
    random: () => new Uint8Array([seed++, 1, 2, 3, 4]),
  }
  return { deps, stored, marks, sent }
}

// tsx corre este archivo como CommonJS: sin await de nivel superior.
async function main(): Promise<void> {
  const human = { fillMs: 5000, website: '' }
  const request = { clientKey: '203.0.113.7', userAgent: 'Mozilla/5.0 Test', userId: null }

  // Una sugerencia: se guarda, se avisa con Reply-To y vuelve el número.
  {
    const h = harness()
    const res = await submitSiteFeedback({ ...human, kind: 'suggestion', message: 'Un filtro por departamento', email: 'p@example.com' }, request, h.deps)
    assert.equal(res.status, 'ok')
    if (res.status === 'ok') {
      assert.ok(res.ticketId.startsWith('SUG-') && isTicketId(res.ticketId))
      assert.equal(res.emailed, true)
    }
    assert.equal(h.stored.length, 1)
    assert.equal(h.stored[0]!.userAgent, null, 'sin datos técnicos no se guarda el navegador')
    assert.equal(h.sent.length, 1)
    assert.equal(h.sent[0]!.replyTo, 'p@example.com')
    assert.equal(h.sent[0]!.to, 'equipo@example.com')
    assert.deepEqual(h.marks, [{ ticketId: h.stored[0]!.ticketId, ok: true }])
  }

  // Un error con datos técnicos guarda el navegador; sin correo no hay Reply-To.
  {
    const h = harness()
    const res = await submitSiteFeedback({ ...human, kind: 'bug', message: 'El botón Exportar no descarga nada', includeTech: true, tech: { viewport: '390x844' }, path: '/x?q=1' }, { ...request, userId: 'uid-1' }, h.deps)
    assert.equal(res.status, 'ok')
    assert.ok(res.status === 'ok' && res.ticketId.startsWith('BUG-'))
    assert.equal(h.stored[0]!.userAgent, 'Mozilla/5.0 Test')
    assert.equal(h.stored[0]!.userId, 'uid-1')
    assert.equal(h.stored[0]!.path, '/x')
    assert.equal(h.sent[0]!.replyTo, undefined)
  }

  // Trampa y envío rápido: contestan "recibido" y no guardan nada.
  {
    const h = harness()
    const trap = await submitSiteFeedback({ kind: 'bug', message: 'El botón Exportar no descarga nada', website: 'x', fillMs: 9000 }, request, h.deps)
    const fast = await submitSiteFeedback({ kind: 'bug', message: 'El botón Exportar no descarga nada', fillMs: 300 }, request, h.deps)
    assert.equal(trap.status, 'dropped')
    assert.equal(fast.status, 'dropped')
    assert.ok(trap.status === 'dropped' && isTicketId(trap.ticketId), 'el bot ve un número con forma real')
    assert.equal(h.stored.length, 0)
    assert.equal(h.sent.length, 0)
  }

  // Inválido: 400 sin guardar.
  {
    const h = harness()
    const res = await submitSiteFeedback({ ...human, kind: 'bug', message: 'corto' }, request, h.deps)
    assert.deepEqual(res, { status: 'invalid', error: 'message_short' })
    assert.equal(h.stored.length, 0)
  }

  // Tope por conexión: 5 por minuto, el sexto es 429. Otra conexión sigue pasando.
  {
    const h = harness()
    const body = { ...human, kind: 'suggestion', message: 'Un filtro por departamento' }
    for (let i = 0; i < 5; i++) assert.equal((await submitSiteFeedback(body, request, h.deps)).status, 'ok')
    assert.equal((await submitSiteFeedback(body, request, h.deps)).status, 'rate_limited')
    assert.equal((await submitSiteFeedback(body, { ...request, clientKey: '198.51.100.9' }, h.deps)).status, 'ok')
    assert.equal(h.stored.length, 6)
  }

  // El correo falla (excepción o error de Resend): el mensaje queda guardado y el pedido sale bien.
  for (const mailFails of ['throw', 'error'] as const) {
    const h = harness({ mailFails })
    const res = await submitSiteFeedback({ ...human, kind: 'bug', message: 'El botón Exportar no descarga nada' }, request, h.deps)
    assert.equal(res.status, 'ok', `correo ${mailFails}: el pedido no falla`)
    assert.ok(res.status === 'ok' && res.emailed === false)
    assert.equal(h.stored.length, 1, `correo ${mailFails}: el mensaje quedó guardado`)
    assert.deepEqual(h.marks, [{ ticketId: h.stored[0]!.ticketId, ok: false }])
  }

  // Sin transporte de correo: guarda y no intenta avisar.
  {
    const h = harness({ noMailer: true })
    const res = await submitSiteFeedback({ ...human, kind: 'suggestion', message: 'Un filtro por departamento' }, request, h.deps)
    assert.ok(res.status === 'ok' && res.emailed === false)
    assert.equal(h.stored.length, 1)
    assert.equal(h.marks.length, 0)
  }

  // Un ticketId repetido se reintenta una vez con otro número.
  {
    const h = harness({ duplicateOnce: true })
    const res = await submitSiteFeedback({ ...human, kind: 'suggestion', message: 'Un filtro por departamento' }, request, h.deps)
    assert.equal(res.status, 'ok')
    assert.equal(h.stored.length, 1)
  }

  // La base cae: el error sube (la ruta contesta 500 y el formulario conserva el texto).
  {
    const h = harness()
    h.deps.store = async () => { throw new Error('mongo down') }
    await assert.rejects(submitSiteFeedback({ ...human, kind: 'suggestion', message: 'Un filtro por departamento' }, request, h.deps), /mongo down/)
    assert.equal(h.sent.length, 0, 'sin guardar no se avisa')
  }

  // Tope de avisos por hora: guarda todo, avisa hasta el tope.
  {
    const h = harness()
    h.deps.limits = { ...createFeedbackLimits(), notices: new FixedWindow(2, 3_600_000) }
    for (let i = 0; i < 3; i++) {
      await submitSiteFeedback({ ...human, kind: 'suggestion', message: 'Un filtro por departamento' }, { ...request, clientKey: `10.0.0.${i}` }, h.deps)
    }
    assert.equal(h.stored.length, 3)
    assert.equal(h.sent.length, 2)
  }
}

main().then(() => {
  console.log('site-feedback: ok')
}, (err) => {
  console.error(err)
  process.exit(1)
})
