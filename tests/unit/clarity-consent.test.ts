/**
 * Clarity carga sólo después de que la persona acepta la medición.
 *
 * El script de Microsoft deja cookies propias (CLID, MUID) apenas baja, aunque se le pida el modo
 * sin cookies. Hasta el 24-12-2026 cargaba antes de la decisión y la política decía lo contrario.
 * La prueba corre el plugin real con un navegador simulado.
 */
import assert from 'node:assert/strict'

type State = 'unset' | 'granted' | 'denied'

/** Corre el plugin con una decisión inicial y devuelve lo que pasó y cómo cambiarla. */
async function runPlugin(initial: State) {
  const scripts: string[] = []
  let onChange: (state: State) => void = () => {}
  const state = { value: initial }
  const win: Record<string, unknown> = { location: { search: '', hostname: 'conlatuya.checkleaked.cc' } }

  Object.assign(globalThis, {
    window: win,
    document: {
      createElement: () => ({ src: '' }),
      head: { appendChild: (el: { src: string }) => scripts.push(el.src) },
    },
    defineNuxtPlugin: (plugin: unknown) => plugin,
    useRuntimeConfig: () => ({ public: { clarityId: 'abc' } }),
    useConsent: () => ({ state, hydrated: { value: true }, hydrate: () => {} }),
    onNuxtReady: (run: () => void) => run(),
    watch: (_source: unknown, run: (state: State) => void) => { onChange = run },
  })

  const { default: plugin } = await import('../../app/plugins/clarity.client') as unknown as {
    default: { setup: (app: object) => void }
  }
  plugin.setup({})

  const calls = () => ((win.clarity as { q?: unknown[][] } | undefined)?.q ?? [])
  return { scripts, calls, decide: (next: State) => { state.value = next; onChange(next) } }
}

async function main(): Promise<void> {
  const undecided = await runPlugin('unset')
  assert.deepEqual(undecided.scripts, [], 'sin decisión no baja nada de Microsoft')
  undecided.decide('granted')
  assert.deepEqual(undecided.scripts, ['https://www.clarity.ms/tag/abc'])
  assert.deepEqual(undecided.calls().at(-1), ['consentv2', { analytics_Storage: 'granted', ad_Storage: 'denied' }])

  // Reabrir el aviso, o rechazar después de aceptar, detiene la grabación en curso.
  undecided.decide('unset')
  assert.deepEqual(undecided.calls().at(-1), ['stop'])
  undecided.decide('granted')
  assert.equal(undecided.scripts.length, 1, 'el script no se agrega dos veces')

  const refused = await runPlugin('denied')
  assert.deepEqual(refused.scripts, [])

  const accepted = await runPlugin('granted')
  assert.equal(accepted.scripts.length, 1)

  console.log('clarity-consent.test OK')
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
