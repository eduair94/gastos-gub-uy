import { budgetKey, createEventBudget, isAutomatedBrowser, reportPath, scrubEvent, shouldReportBrowserError } from '~/utils/error-reporting'

/**
 * Errores del navegador a Sentry.
 *
 * El SDK se descarga recién con la primera falla: una visita sin errores no paga
 * nada. No usa cookies ni guarda nada en el equipo. Si la persona rechazó la
 * medición, no se envía ningún reporte.
 */
const EVENTS_PER_VISIT = 5
const DEV_HOSTS = new Set(['localhost', '127.0.0.1', '0.0.0.0', '[::1]'])

type Capture = (error: unknown, tags: Record<string, string>) => void

async function loadCapture(dsn: string, release: string | undefined): Promise<Capture> {
  const { BrowserClient, Scope, dedupeIntegration, defaultStackParser, eventFiltersIntegration, makeFetchTransport }
    = await import('@sentry/browser')
  const allow = createEventBudget({ total: EVENTS_PER_VISIT, perKey: 1, windowMs: Number.POSITIVE_INFINITY })
  const client = new BrowserClient({
    dsn,
    environment: 'production',
    release,
    transport: makeFetchTransport,
    stackParser: defaultStackParser,
    integrations: [eventFiltersIntegration(), dedupeIntegration()],
    beforeSend(event) {
      const clean = scrubEvent(event as Parameters<typeof scrubEvent>[0])
      return allow(budgetKey(clean)) ? clean as typeof event : null
    },
  })
  const scope = new Scope()
  scope.setClient(client)
  client.init()
  return (error, tags) => {
    scope.captureException(error, { captureContext: { tags } })
  }
}

export default defineNuxtPlugin({
  name: 'sentry',
  enforce: 'pre',
  setup(nuxtApp) {
    const { sentryDsn, release } = useRuntimeConfig().public as { sentryDsn?: string, release?: string }
    if (!sentryDsn || import.meta.dev || DEV_HOSTS.has(window.location.hostname)) return
    if (isAutomatedBrowser(window.navigator)) return

    const consent = useConsent()
    let capture: Promise<Capture | null> | undefined

    async function report(source: string, error: unknown) {
      if (!shouldReportBrowserError(error)) return
      if (!consent.hydrated.value) consent.hydrate()
      if (consent.state.value === 'denied') return
      const tags = { runtime: 'browser', source, path: reportPath(window.location.pathname) }
      capture ??= loadCapture(sentryDsn as string, release).catch(() => null)
      ;(await capture)?.(error, tags)
    }

    nuxtApp.hook('vue:error', error => void report('vue', error))
    nuxtApp.hook('app:error', error => void report('app', error))
    window.addEventListener('error', event => void (event.error && report('window', event.error)))
    window.addEventListener('unhandledrejection', event => void report('promise', event.reason))
  },
})
