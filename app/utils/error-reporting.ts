/**
 * Reglas del reporte de errores a Sentry. Las usan el plugin del navegador
 * (plugins/sentry.client.ts) y el de Nitro (server/plugins/sentry.ts).
 *
 * Un evento sale con lo mínimo para arreglar la falla: tipo, mensaje, pila,
 * ruta y etiquetas. `scrubEvent` arma el evento de cero con esos campos. Lo que
 * el SDK agregue por su cuenta (usuario, cabeceras, cookies, consola) no viaja.
 *
 * Archivo puro: sin Nuxt y sin el SDK, para probarlo con tsx.
 */

export type ErrorEventTags = Record<string, string>

interface Frame {
  filename?: string | undefined
  function?: string | undefined
  module?: string | undefined
  lineno?: number | undefined
  colno?: number | undefined
  in_app?: boolean | undefined
}

/** La parte de un evento de Sentry que este sitio envía. */
export interface ReportedEvent {
  event_id?: string | undefined
  timestamp?: number | undefined
  platform?: string | undefined
  level?: string | undefined
  environment?: string | undefined
  release?: string | undefined
  message?: string | undefined
  tags?: Record<string, unknown> | undefined
  exception?: {
    values?: {
      type?: string | undefined
      value?: string | undefined
      mechanism?: { type?: string | undefined, handled?: boolean | undefined } | undefined
      stacktrace?: { frames?: Frame[] | undefined } | undefined
    }[] | undefined
  } | undefined
}

const MAX_TEXT = 500

/**
 * Quita de un texto lo que puede identificar a alguien o abrir una puerta:
 * credenciales en una URL, parámetros de búsqueda, correos y tokens largos.
 */
export function scrubText(value: unknown): string {
  return String(value ?? '')
    .slice(0, MAX_TEXT * 4)
    .replace(/\b(?:mongodb(?:\+srv)?|rediss?):\/\/\S+/gi, '[uri]')
    .replace(/:\/\/[^\s/@]+@/g, '://[credencial]@')
    .replace(/[?#][^\s"'<>)\]]*=[^\s"'<>)\]]*/g, '')
    .replace(/[\w.+-]+(?:@|%40)[\w-]+(?:\.[\w-]+)+/g, '[correo]')
    .replace(/\bBearer\s+\S+/gi, 'Bearer [token]')
    .replace(/\bgk_(?:live|test)_\w+/g, '[token]')
    .replace(/\b(?=\w*\d)(?=\w*[A-Za-z])\w{32,}\b/g, '[token]')
    .slice(0, MAX_TEXT)
}

/** La ruta de una página o de un endpoint, sin parámetros ni ancla. */
export function reportPath(url: unknown): string {
  const path = String(url ?? '').replace(/^https?:\/\/[^/]+/i, '').split(/[?#]/)[0] || '/'
  return scrubText(path).slice(0, 180)
}

/** El error original: el más profundo de la cadena `cause` que sea un Error. */
export function rootError(error: unknown): unknown {
  let current = error
  for (let depth = 0; depth < 5; depth += 1) {
    const cause = (current as { cause?: unknown } | null | undefined)?.cause
    if (!(cause instanceof Error)) break
    current = cause
  }
  return current
}

/** El código HTTP de un error de h3, Nuxt u ofetch. */
export function errorStatus(error: unknown): number | undefined {
  const { statusCode, status } = (error ?? {}) as { statusCode?: unknown, status?: unknown }
  const code = Number(statusCode ?? status)
  return Number.isInteger(code) && code >= 100 && code <= 599 ? code : undefined
}

/** Respuestas 5xx que el sitio da a propósito. No son una falla. */
const EXPECTED_REFUSALS
  = /Another export is already running|Statistics timed out for this filter set|Telegram no está configurado|La autenticación no está disponible|El enlace lo manda Firebase/

/**
 * Producción corre en Linux. Un build de prueba en una máquina con Windows lleva el mismo
 * DSN: sin base ni Redis, llenaba el proyecto con fallas que ningún lector vio (7 de los 17
 * problemas abiertos el 24-12-2026).
 */
export function isProductionHost(platform: string): boolean {
  return platform !== 'win32'
}

/**
 * El visitante cerró la conexión mientras el servidor leía el cuerpo de su pedido (GASTOS-GUB-W).
 * Node lanza `aborted` con el código `ECONNRESET`. Una respuesta ajena que se corta lanza lo
 * mismo: `requestComplete` las separa, porque ahí el pedido del visitante llegó entero.
 */
function isClientDisconnect(error: unknown, requestComplete: boolean): boolean {
  const { message, code } = (rootError(error) ?? {}) as { message?: unknown, code?: unknown }
  return !requestComplete && message === 'aborted' && code === 'ECONNRESET'
}

/** Decide si Nitro reporta un error: sólo las fallas propias, no los rechazos. */
export function shouldReportServerError(error: unknown, requestComplete = true): boolean {
  if (isClientDisconnect(error, requestComplete)) return false
  const status = errorStatus(error)
  if (status !== undefined && status < 500) return false
  const message = (error as { message?: unknown } | null | undefined)?.message
  return !EXPECTED_REFUSALS.test(String(message ?? ''))
}

/**
 * Lo que el navegador cuenta y el sitio no puede arreglar: la red que se corta,
 * un pedido cancelado, un chunk viejo después de un deploy (Nuxt recarga solo) y
 * un nodo que movió el traductor del navegador.
 */
const BROWSER_NOISE = [
  /Failed to fetch|NetworkError|Load failed|<no response>|network connection was lost/i,
  /AbortError|The operation was aborted|signal is aborted/i,
  /dynamically imported module|Importing a module script failed|Loading (?:CSS )?chunk|Unable to preload CSS/i,
  /ResizeObserver loop/i,
  /^Script error\.?$/i,
  // Un lector de datos estructurados que alguna app de iPhone inyecta en la página. Supone que cada
  // bloque JSON-LD es un objeto, y los del sitio son listas. Ningún código del sitio lee `@context`.
  /\["@context"\]\.toLowerCase/,
  /(?:insertBefore|removeChild|appendChild|replaceChild)' on 'Node'|is not a child of this node/i,
]

/** Decide si el navegador reporta un error. Con código HTTP ya lo reportó Nitro. */
export function shouldReportBrowserError(error: unknown): boolean {
  const root = rootError(error)
  if (root === null || root === undefined) return false
  if (errorStatus(root) !== undefined) return false
  const { name, message } = root as { name?: unknown, message?: unknown }
  const text = typeof root === 'string' ? root : `${String(name ?? '')}: ${String(message ?? '')}`
  const bare = typeof root === 'string' ? root : String(message ?? '')
  return !BROWSER_NOISE.some(noise => noise.test(text) || noise.test(bare))
}

const AUTOMATED_AGENT
  = /bot\/|compatible; [^;)]*bot|\+https?:\/\/|crawl|spider|slurp|headless|lighthouse|pagespeed|facebookexternalhit|meta-external|yandex|baidu|bytespider|petalbot|bingpreview|google-inspectiontool|googleother|applebot|phantomjs|puppeteer|playwright|selenium|python|curl\/|wget/i

/** Un robot corta pedidos a mitad de camino: sus fallas no son las de un lector. */
export function isAutomatedBrowser(nav: { userAgent?: string, webdriver?: boolean } | undefined): boolean {
  if (!nav) return false
  return nav.webdriver === true || !nav.userAgent || AUTOMATED_AGENT.test(nav.userAgent)
}

/** El evento con sólo los campos permitidos y con cada texto limpio. */
export function scrubEvent(event: ReportedEvent): ReportedEvent {
  const tags: ErrorEventTags = {}
  for (const [key, value] of Object.entries(event.tags ?? {})) tags[key] = scrubText(value).slice(0, 180)
  return {
    event_id: event.event_id,
    timestamp: event.timestamp,
    platform: event.platform,
    level: event.level,
    environment: event.environment,
    release: event.release,
    tags,
    ...(event.message ? { message: scrubText(event.message) } : {}),
    ...(event.exception?.values
      ? {
          exception: {
            values: event.exception.values.map(({ type, value, mechanism, stacktrace }) => ({
              type,
              value: scrubText(value),
              ...(mechanism ? { mechanism: { type: mechanism.type, handled: mechanism.handled } } : {}),
              ...(stacktrace?.frames
                ? {
                    stacktrace: {
                      frames: stacktrace.frames.map(frame => ({
                        filename: frame.filename?.split(/[?#]/)[0],
                        function: frame.function,
                        module: frame.module,
                        lineno: frame.lineno,
                        colno: frame.colno,
                        in_app: frame.in_app,
                      })),
                    },
                  }
                : {}),
            })),
          },
        }
      : {}),
  }
}

/**
 * Tope de eventos por ventana, en total y por falla. El plan de Sentry no pone
 * límite por clave: sin este tope, una falla en bucle gasta la cuota del mes de
 * todos los proyectos de la organización.
 */
export function createEventBudget(options: { total: number, perKey: number, windowMs: number, now?: () => number }) {
  const now = options.now ?? Date.now
  let windowStart = now()
  let used = 0
  let byKey = new Map<string, number>()
  return (key: string): boolean => {
    if (now() - windowStart >= options.windowMs) {
      windowStart = now()
      used = 0
      byKey = new Map()
    }
    const seen = byKey.get(key) ?? 0
    if (used >= options.total || seen >= options.perKey) return false
    used += 1
    byKey.set(key, seen + 1)
    return true
  }
}

/** Identifica una falla para el tope: el tipo y el mensaje sin números. */
export function budgetKey(event: ReportedEvent): string {
  const first = event.exception?.values?.[0]
  return `${first?.type ?? ''}|${(first?.value ?? event.message ?? '').replace(/\d+/g, '#').slice(0, 120)}`
}
