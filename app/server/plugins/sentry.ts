import { captureException, createStackParser, createTransport, dedupeIntegration, getCurrentScope } from '@sentry/core'
import { ServerRuntimeClient, nodeStackLineParser } from '@sentry/core/server'
import {
  budgetKey,
  createEventBudget,
  errorStatus,
  isProductionHost,
  reportPath,
  rootError,
  scrubEvent,
  shouldReportServerError,
} from '../../utils/error-reporting'

/**
 * Errores del servidor a Sentry.
 *
 * Usa `ServerRuntimeClient` y no `@sentry/node`: el init de Node instala
 * OpenTelemetry y manejadores globales del proceso, y acá sólo hacen falta los
 * errores. Nitro ya junta en el hook `error` las fallas de un handler, las del
 * render y las promesas sin manejar.
 */
const EVENTS_PER_HOUR = 40
const SAME_ERROR_PER_HOUR = 3
const HOUR_MS = 60 * 60 * 1000

export default defineNitroPlugin((nitroApp) => {
  const config = useRuntimeConfig()
  const dsn = config.public.sentryDsn as string | undefined
  if (!dsn || import.meta.dev || import.meta.prerender || !isProductionHost(process.platform)) return

  const allow = createEventBudget({ total: EVENTS_PER_HOUR, perKey: SAME_ERROR_PER_HOUR, windowMs: HOUR_MS })
  const client = new ServerRuntimeClient({
    dsn,
    environment: 'production',
    release: String(config.buildCommit || '') || undefined,
    platform: 'node',
    runtime: { name: 'node', version: process.version },
    integrations: [dedupeIntegration()],
    stackParser: createStackParser(nodeStackLineParser()),
    transport: options => createTransport(options, async (request) => {
      const response = await fetch(options.url, {
        method: 'POST',
        body: request.body as BodyInit,
        signal: AbortSignal.timeout(5000),
      })
      await response.arrayBuffer()
      return {
        statusCode: response.status,
        headers: {
          'x-sentry-rate-limits': response.headers.get('x-sentry-rate-limits'),
          'retry-after': response.headers.get('retry-after'),
        },
      }
    }),
    beforeSend(event) {
      const clean = scrubEvent(event as Parameters<typeof scrubEvent>[0])
      return allow(budgetKey(clean)) ? clean as typeof event : null
    },
  })
  getCurrentScope().setClient(client)
  client.init()

  nitroApp.hooks.hook('error', (error, { event, tags }) => {
    if (!shouldReportServerError(error, event?.node?.req?.complete ?? true)) return
    captureException(rootError(error), {
      tags: {
        runtime: 'nitro',
        // Sin pedido, `tags` dice qué parte del código la reportó. Antes parecía una falla de la portada.
        path: event ? reportPath(event.path) : (Array.isArray(tags) && tags.join(' ')) || 'none',
        method: event?.method ?? 'none',
        http_status: String(errorStatus(error) ?? 500),
      },
    })
  })
  nitroApp.hooks.hook('close', async () => {
    await client.flush(2000)
  })
})
