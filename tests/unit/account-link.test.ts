/** El enlace para entrar y el de contraseña nueva (app/server/utils/account-link.ts). */
import assert from 'node:assert/strict'

import { accountLinkLimits, sendAccountLink } from '../../app/server/utils/account-link'
import type { AccountLinkRequest } from '../../app/server/utils/account-link'
import type { MailMessage } from '../../src/services/mailer'

const coded = (code: string) => Object.assign(new Error(code), { code })

function harness(opts: { user?: 'none' | 'disabled' | 'down', mail?: 'error', link?: 'error' } = {}) {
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
  return { mails, urls, ask }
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

  // Topes: por dirección aunque cambie la IP, por IP aunque cambie la dirección, y en total.
  const victim = harness()
  const perAddress = []
  for (let i = 0; i < 5; i++) perAddress.push((await victim.ask({ clientId: `2.2.2.${i}` })).status)
  assert.deepEqual(perAddress, ['sent', 'sent', 'sent', 'too-many', 'too-many'])
  const sprayer = harness()
  for (let i = 0; i < 30; i++) await sprayer.ask({ email: `p${i}@x.uy` })
  assert.equal(sprayer.mails.length, 20)
  const botnet = harness()
  let last = ''
  for (let i = 0; i < 301; i++) last = (await botnet.ask({ email: `p${i}@x.uy`, clientId: `ip${i}` })).status
  assert.equal(last, 'full')
  assert.equal(botnet.mails.length, 300)

  console.log('account-link: ok')
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
