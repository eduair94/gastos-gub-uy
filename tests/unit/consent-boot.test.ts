/**
 * El aviso de cookies viene en el HTML y un script en línea lo oculta a quien ya eligió.
 *
 * Antes aparecía cuando montaba Vue: su texto era el LCP de `/contracts` y `/suppliers`, de 4 a 6 s
 * en un teléfono (medido el 24-12-2026). La prueba corre el script real en un navegador simulado.
 *
 * Corré: npx tsx tests/unit/consent-boot.test.ts
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { runInNewContext } from 'node:vm'
import { CONSENT_STORAGE_KEY, CONSENT_VERSION, consentBootScript } from '../../app/utils/consent-boot'

function boot(saved: string | null, { blocked = false, live = false } = {}) {
  const store = new Map<string, string>(saved === null ? [] : [[CONSENT_STORAGE_KEY, saved]])
  const classes = new Set<string>()
  let onClick: (event: { target: unknown }) => void = () => {}
  const win: Record<string, unknown> = live ? { __consentLive: true } : {}
  const guard = <T>(run: () => T) => {
    if (blocked) throw new Error('SecurityError')
    return run()
  }
  runInNewContext(consentBootScript, {
    window: win,
    document: {
      documentElement: { classList: { add: (name: string) => classes.add(name) } },
      addEventListener: (_type: string, listener: typeof onClick) => { onClick = listener },
    },
    localStorage: {
      getItem: (key: string) => guard(() => store.get(key) ?? null),
      setItem: (key: string, value: string) => guard(() => store.set(key, value)),
    },
  })
  const button = (choice: string | null) => ({
    target: { closest: () => choice && { getAttribute: () => choice } },
  })
  return {
    hidden: () => classes.has('consent-known'),
    stored: () => JSON.parse(store.get(CONSENT_STORAGE_KEY) ?? 'null') as { v: number, choice: string } | null,
    click: (choice: string | null) => onClick(button(choice)),
    win,
  }
}

const decided = (choice: string, v = CONSENT_VERSION) => JSON.stringify({ v, choice, at: '2026-12-24' })

assert.equal(boot(null).hidden(), false, 'quien no eligió ve el aviso')
assert.equal(boot(decided('granted')).hidden(), true)
assert.equal(boot(decided('denied')).hidden(), true)
assert.equal(boot(decided('granted', CONSENT_VERSION - 1)).hidden(), false, 'una versión vieja se vuelve a preguntar')
assert.equal(boot('{roto').hidden(), false)
assert.equal(boot(null, { blocked: true }).hidden(), false, 'sin almacenamiento no falla')

// Un clic antes de que Vue monte vale.
const early = boot(null)
early.click(null)
assert.equal(early.hidden(), false, 'un clic fuera del aviso no decide nada')
early.click('denied')
assert.equal(early.hidden(), true)
assert.equal(early.stored()?.choice, 'denied')
assert.equal(early.stored()?.v, CONSENT_VERSION)
assert.equal(early.win.__consentChoice, 'denied')

// Con Vue montado, decide el componente y el script no se mete.
const live = boot(null, { live: true })
live.click('granted')
assert.equal(live.stored(), null)

const config = readFileSync(resolve(__dirname, '../../app/nuxt.config.ts'), 'utf8')
assert.ok(config.includes('innerHTML: consentBootScript'), 'el script tiene que estar en el <head>')

console.log('OK: el aviso de cookies viene en el HTML')
