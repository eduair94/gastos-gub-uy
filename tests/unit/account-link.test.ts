/** El enlace para entrar y el de contraseña nueva (app/server/utils/account-link.ts). */
import assert from 'node:assert/strict'

import { accountLinkLimits, clientKey, mailboxKey, sendAccountLink } from '../../app/server/utils/account-link'
import type { AccountLinkRequest } from '../../app/server/utils/account-link'
import { requestAccountLink } from '../../app/utils/account-link'
import type { MailMessage } from '../../src/services/mailer'

const coded = (code: string) => Object.assign(new Error(code), { code })

function harness(opts: { user?: 'none' | 'disabled' | 'down' | 'hangs', mail?: 'error', link?: 'error' } = {}) {
  const mails: MailMessage[] = []
  const urls: string[] = []
  const link = (mode: string) => {
    if (opts.link) throw coded('auth/unauthorized-continue-uri')
    return `https://p.firebaseapp.com/__/auth/action?mode=${mode}&oobCode=abc&lang=en`
  }
  const deps = {
    auth: {
      getUserByEmail: async () => {
        if (opts.user === 'none') throw coded('auth/user-not-found')
        if (opts.user === 'hangs') return new Promise(() => {})
        if (opts.user === 'down') throw coded('auth/internal-error')
        return { disabled: opts.user === 'disabled' }
      },
      generatePasswordResetLink: async () => link('resetPassword'),
      generateSignInWithEmailLink: async (_: string, settings: { url: string }) => {
        urls.push(settings.url)
        return link('signIn')
      },
    } as never,
    mailer: { send: async (m: MailMessage) => {
      mails.push(m)
      return opts.mail ? { ok: false, error: 'caído' } : { ok: true }
    } },
    siteUrl: 'https://x.test',
    limits: accountLinkLimits(),
  }
  const ask = (req: Partial<AccountLinkRequest> = {}) =>
    sendAccountLink({ kind: 'signin', email: 'Ana@Example.com ', locale: 'es', clientId: '1.1.1.1', ...req }, deps)
  return { mails, urls, ask, opts }
}

async function main(): Promise<void> {
  // Entrar: sale a la dirección normalizada, vuelve a la página pedida y en el idioma de quien pide.
  const signIn = harness()
  assert.deepEqual(await signIn.ask({ redirect: '/app/alertas?new=1' }), { status: 'sent' })
  assert.equal(signIn.mails[0]!.to, 'ana@example.com')
  assert.equal(signIn.urls[0], 'https://x.test/auth/callback?redirect=%2Fapp%2Falertas%3Fnew%3D1')
  assert.match(signIn.mails[0]!.text, /oobCode=abc&lang=es/)
  await signIn.ask({ locale: 'en', redirect: '//otro.com' })
  assert.equal(signIn.urls[1], 'https://x.test/en/auth/callback?redirect=%2Fen%2Fapp', 'un destino de otro sitio se descarta')
  assert.equal(signIn.mails[1]!.subject, 'Your sign-in link')

  // Contraseña nueva: la respuesta no dice si hay cuenta.
  const reset = harness()
  assert.deepEqual(await reset.ask({ kind: 'reset' }), { status: 'sent' })
  assert.match(reset.mails[0]!.text, /mode=resetPassword/)
  for (const user of ['none', 'disabled'] as const) {
    const silent = harness({ user })
    assert.deepEqual(await silent.ask({ kind: 'reset' }), { status: 'sent' }, user)
    assert.equal(silent.mails.length, 0, `${user}: no sale ningún correo`)
  }

  // Una falla se dice: el navegador se lo pide a Firebase.
  for (const broken of [harness({ mail: 'error' }), harness({ link: 'error' })]) assert.equal((await broken.ask()).status, 'failed')
  assert.equal((await harness({ user: 'down' }).ask({ kind: 'reset' })).status, 'failed')

  for (const email of ['', 'ana', 'ana@x', 'a@b.uy,c@d.uy', 'a@b.uy\nBcc: c@d.uy', `${'a'.repeat(160)}@b.uy`]) {
    const bad = harness()
    assert.equal((await bad.ask({ email })).status, 'invalid-email', email)
    assert.equal(bad.mails.length, 0)
  }

  const slow = Date.now()
  assert.equal((await harness({ user: 'hangs' }).ask({ kind: 'reset' })).status, 'failed', 'Firebase colgado no cuelga el pedido')
  assert.ok(Date.now() - slow < 6_000)

  // Con el correo caído, una cuenta que existe y una que no contestan lo mismo.
  const down = harness({ mail: 'error' })
  await down.ask()
  for (const user of [undefined, 'none'] as const) {
    down.opts.user = user
    assert.deepEqual(await down.ask({ kind: 'reset', email: `${user}@x.uy` }), { status: 'use-firebase' }, String(user))
  }

  // Un destino larguísimo va al inicio, no cortado por la mitad.
  const long = harness()
  await long.ask({ redirect: `/contracts?q=${'ñ'.repeat(3_000)}` })
  assert.equal(long.urls[0], 'https://x.test/auth/callback?redirect=%2Fapp')

  // Topes: pasado uno, manda Firebase. Nunca es una negativa: un extraño dejaría afuera a la persona.
  const victim = harness()
  const perAddress = []
  for (let i = 0; i < 5; i++) perAddress.push((await victim.ask({ clientId: `2.2.2.${i}`, email: `ana+${i}@gmail.com` })).status)
  assert.deepEqual(perAddress, ['sent', 'sent', 'sent', 'use-firebase', 'use-firebase'])
  const sprayer = harness()
  for (let i = 0; i < 30; i++) await sprayer.ask({ email: `p${i}@x.uy`, clientId: `2800:a4:1:2::${i}` })
  assert.equal(sprayer.mails.length, 20)
  const botnet = harness()
  let last = ''
  for (let i = 0; i < 21; i++) last = (await botnet.ask({ email: `p${i}@x.uy`, clientId: `ip${i}` })).status
  assert.equal(last, 'use-firebase')
  assert.equal(botnet.mails.length, 20)

  // El tope de un día: tres por ventana de diez minutos, diez en total.
  const now = Date.now
  try {
    const patient = harness()
    let clock = now()
    Date.now = () => clock
    for (let i = 0; i < 15; i++) {
      await patient.ask({ clientId: `3.3.3.${i}` })
      clock += 11 * 60_000
    }
    assert.equal(patient.mails.length, 10)
  }
  finally {
    Date.now = now
  }

  assert.equal(mailboxKey('a.na+x@gmail.com'), 'ana@gmail.com')
  assert.equal(mailboxKey('a.na+x@x.uy'), 'a.na@x.uy')
  assert.equal(clientKey('2800:00a4:1:2:3:4:5:6'), '2800:a4:1:2')
  assert.equal(clientKey('2800:a4::9'), '2800:a4:0:0')
  assert.equal(clientKey('::ffff:1.2.3.4'), '::ffff:1.2.3.4')

  // El navegador: un tope, una falla o la falta de conexión pasan a Firebase. Una dirección inválida no.
  const ask = async (statusCode: number | null) => {
    let firebase = 0
    await requestAccountLink(
      async () => { if (statusCode !== null) throw Object.assign(new Error('x'), { statusCode }) },
      async () => { firebase++ },
    )
    return firebase
  }
  assert.equal(await ask(null), 0, 'si el sitio lo mandó, Firebase no manda otro')
  for (const status of [0, 403, 429, 500, 502, 503]) assert.equal(await ask(status), 1, `${status} → Firebase`)
  await assert.rejects(ask(400), { code: 'auth/invalid-email' })

  console.log('account-link: ok')
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
