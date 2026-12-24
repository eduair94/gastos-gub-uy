// Microsoft Clarity: mapas de calor y grabaciones de sesión. Carga sólo cuando
// la persona acepta la medición (composables/useConsent.ts):
//
//   'granted' — carga y une las vistas en una sesión con sus cookies.
//   'unset'   — no carga. Si ya había cargado, se lo detiene.
//   'denied'  — no carga. Si ya había cargado, se lo detiene.
//
// NUNCA lo cargues antes de la decisión, ni con `consentv2` denegado. Ese modo
// sólo frena las cookies propias (_clck, _clsk). El script de Microsoft igual
// deja las suyas: CLID al bajar, y MUID, un identificador de 13 meses, con el
// pixel c.clarity.ms/c.gif. Medido el 24-12-2026; hasta ese día la política de
// privacidad prometía «sin cookies» y no era cierto.
//
// Carga después de que la app queda lista (onNuxtReady), así no compite con el
// primer render. En localhost no carga salvo con ?clarity_debug=1.
//
// Los eventos del sitio llegan a Clarity desde composables/useAnalytics.ts.

const DEV_HOSTS = new Set(['localhost', '127.0.0.1', '0.0.0.0', '[::1]'])

type ClarityFn = ((...args: unknown[]) => void) & { q?: unknown[][] }

/** Medición sí, publicidad nunca. */
const CONSENT_GRANTED = { analytics_Storage: 'granted', ad_Storage: 'denied' }
const CONSENT_DENIED = { analytics_Storage: 'denied', ad_Storage: 'denied' }

export default defineNuxtPlugin({
  name: 'clarity',
  parallel: true,
  setup(nuxtApp) {
    const projectId = useRuntimeConfig().public.clarityId as string | undefined
    if (!projectId) return

    const debug = new URLSearchParams(window.location.search).has('clarity_debug')
    if (DEV_HOSTS.has(window.location.hostname) && !debug) return

    const consent = useConsent()
    const w = window as unknown as { clarity?: ClarityFn }
    let loaded = false

    function call(...args: unknown[]) {
      w.clarity?.(...args)
    }

    function load() {
      if (loaded) return
      loaded = true
      // Cola oficial de Clarity: las llamadas anteriores al script se guardan
      // en `clarity.q` y el script las procesa al llegar.
      const queue: ClarityFn = (...args: unknown[]) => {
        (queue.q = queue.q || []).push(args)
      }
      w.clarity = w.clarity || queue
      const script = document.createElement('script')
      script.async = true
      script.src = `https://www.clarity.ms/tag/${encodeURIComponent(projectId as string)}`
      document.head.appendChild(script)

      const locale = (nuxtApp.$i18n as { locale?: { value: string } } | undefined)?.locale?.value
      if (locale) call('set', 'locale', locale)
    }

    function apply(state: typeof consent.state.value) {
      if (state !== 'granted') {
        if (loaded) {
          call('consentv2', CONSENT_DENIED)
          call('stop')
        }
        return
      }
      load()
      call('consentv2', CONSENT_GRANTED)
    }

    onNuxtReady(() => {
      // analytics.client.ts suele hidratar antes. Si no, lo hace este plugin.
      if (!consent.hydrated.value) consent.hydrate()
      apply(consent.state.value)
      watch(consent.state, apply)
    })
  },
})
