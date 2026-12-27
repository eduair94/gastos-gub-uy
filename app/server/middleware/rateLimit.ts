import { defineEventHandler, getHeader } from 'h3'
import { isInProcessRequest, MCP_READ_HEADER } from '../utils/request-origin'
import { tooManyRequests } from '../utils/too-many-requests'

// Simple in-memory rate limiter
// In production, consider using Redis or a more sophisticated solution
interface ClientData {
  count: number
  resetTime: number
  /** El primer rechazo de esta ventana ya se avisó. */
  reported?: boolean
}

class RateLimiter {
  private requests: Map<string, ClientData> = new Map()
  private maxRequests: number
  private windowMs: number

  constructor(maxRequests = 100, windowMs = 60000) { // 100 requests per minute by default
    this.maxRequests = maxRequests
    this.windowMs = windowMs
  }

  isAllowed(clientId: string): boolean {
    const now = Date.now()
    const clientData = this.requests.get(clientId)

    if (!clientData || now > clientData.resetTime) {
      // Reset window for this client
      this.requests.set(clientId, {
        count: 1,
        resetTime: now + this.windowMs,
      })
      return true
    }

    if (clientData.count >= this.maxRequests) {
      return false
    }

    clientData.count++
    return true
  }

  /** True una sola vez por ventana: sirve para registrar a quién se frena sin llenar el registro. */
  firstRejection(clientId: string): boolean {
    const clientData = this.requests.get(clientId)
    if (!clientData || clientData.reported) return false
    clientData.reported = true
    return true
  }

  cleanup(): void {
    const now = Date.now()
    for (const [clientId, data] of this.requests) {
      if (now > data.resetTime) {
        this.requests.delete(clientId)
      }
    }
  }
}

// Create different rate limiters for different types of endpoints
const apiLimiter = new RateLimiter(60, 60000) // 60 requests per minute for API endpoints
const searchLimiter = new RateLimiter(30, 60000) // 30 requests per minute for search endpoints
// `/api/mcp` cuenta acá sus mensajes. Cada lectura que hace una herramienta cuenta además en el cupo
// de siempre de esa ruta: ver `MCP_READ_HEADER`.
const mcpLimiter = new RateLimiter(60, 60000)
const exportLimiter = new RateLimiter(5, 60000) // 5 requests per minute for export endpoints
// Authenticated API-key callers get a much higher ceiling, keyed on the key id
// (not IP) so one integration can't exhaust another's budget. Reads are cheap;
// writes are throttled harder.
const keyedReadLimiter = new RateLimiter(600, 60000)
const keyedWriteLimiter = new RateLimiter(120, 60000)
// Los subpedidos del render SSR tienen su propio cupo, más alto, por IP del visitante.
// Una página hace de 2 a 5 subpedidos: 300 por minuto son de 60 a 150 páginas por minuto.
// El cupo frena a una sola IP que pide páginas con filtros nuevos, que no tienen caché.
const renderLimiter = new RateLimiter(300, 60000)

// Cleanup old entries periodically - only on server where this middleware runs
let cleanupInterval: NodeJS.Timeout | null = null

function startCleanup() {
  if (cleanupInterval) return // Already started

  cleanupInterval = setInterval(() => {
    apiLimiter.cleanup()
    searchLimiter.cleanup()
    mcpLimiter.cleanup()
    exportLimiter.cleanup()
    keyedReadLimiter.cleanup()
    keyedWriteLimiter.cleanup()
    renderLimiter.cleanup()
  }, 5 * 60 * 1000) // Every 5 minutes
}

// Start cleanup when this module is loaded (server-side only)
if (typeof window === 'undefined') {
  startCleanup()
}

/**
 * The real caller's IP — or `null` for our own internal traffic.
 *
 * This box sits behind Cloudflare + a reverse proxy, so `socket.remoteAddress`
 * is the PROXY's address: one value shared by every visitor. Keying the limiter
 * on it throttled the entire site as a single client — 60 requests total per
 * minute across all of Uruguay — and, worse, every SSR page render issues its
 * OWN internal `$fetch` to `/api/...` from loopback, which fell into the same
 * shared bucket. Under any real traffic the bucket emptied, those SSR fetches
 * got 429'd, and the page rendered its not-found state (a real contract showing
 * "No encontramos ese contrato"). So: prefer the IP the edge actually forwards,
 * and never rate-limit our own internal render traffic.
 */
export function getClientId(event: any): string | null {
  const cf = getHeader(event, 'cf-connecting-ip')
  if (cf) return cf.trim()
  const xff = getHeader(event, 'x-forwarded-for')
  if (xff) return xff.split(',')[0]!.trim()
  const xr = getHeader(event, 'x-real-ip')
  if (xr) return xr.trim()

  // No forwarded header means the request did not arrive through the edge:
  // it is either an SSR-internal $fetch (loopback) — which MUST NOT be limited
  // or the server throttles itself — or a direct-to-origin hit. Only the latter
  // (a real, non-loopback socket) is limited; loopback/unknown is trusted.
  const ip = event.node.req.socket?.remoteAddress
  if (!ip || ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1') return null
  return ip
}

/** Los dos primeros grupos de la IP: «66.249.x.x» o «2001:4860::». */
function networkOf(ip: string): string {
  return ip.includes(':') ? `${ip.split(':').slice(0, 2).join(':')}::` : `${ip.split('.').slice(0, 2).join('.')}.x.x`
}

function getRateLimiter(path: string): RateLimiter {
  // Match on the path only — a query string must not decide the limit,
  // and the route is `/api/search?q=…` with no trailing slash, so the
  // old `includes('/search/')` test never once matched and every search
  // silently got the loose 60/min bucket instead of 30/min.
  const route = path.split('?')[0].replace(/\/+$/, '')

  if (route === '/api/search' || route.startsWith('/api/search/') || route === '/api/site/search') {
    return searchLimiter
  }
  if (route === '/api/mcp') return mcpLimiter
  // Any export route — the legacy `/api/export*` and per-resource ones like
  // `/api/contacts/export` — gets the strict export bucket (heavy full-set pull).
  if (route === '/api/export' || route.startsWith('/api/export/') || route.endsWith('/export')) {
    return exportLimiter
  }
  return apiLimiter
}

export default defineEventHandler(async (event) => {
  // Only apply rate limiting to API routes
  if (!event.node.req.url?.startsWith('/api/')) {
    return
  }

  // The sitemap sources are never limited.
  //
  // WARNING: chunked sitemaps refetch their whole source once PER CHUNK, so
  // `products` alone asks this handler ten times in a burst from the server
  // itself. One 429 does not just fail that chunk — @nuxtjs/sitemap turns the
  // error into an empty `<urlset>` and then CACHES it, so a transient limit
  // silently withdraws tens of thousands of URLs until the TTL expires.
  // These routes read precomputed id lists and are not a data-exfiltration path.
  if (event.node.req.url.startsWith('/api/__sitemap__/')) {
    return
  }

  // Authenticated API-key callers are limited on their key id, not their IP, at
  // a much higher ceiling. apiAuth.ts already validated the key and set context.
  const apiKey = event.context.apiKey as { id: string } | null
  if (apiKey) {
    // Export is a heavy full-set pull regardless of who asks: a valid key raises
    // the general ceiling but must NOT skip the strict export bucket, or a keyed
    // caller could pull the whole contact directory 600×/min. Throttle it on the
    // key id, separately from the read/write bucket.
    const route = (event.node.req.url || '').split('?')[0].replace(/\/+$/, '')
    if (route.endsWith('/export') && !exportLimiter.isAllowed(`key:${apiKey.id}:export`)) {
      throw tooManyRequests(event)
    }
    const isWrite = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(event.node.req.method || 'GET')
    const limiter = isWrite ? keyedWriteLimiter : keyedReadLimiter
    if (!limiter.isAllowed(`key:${apiKey.id}`)) {
      throw tooManyRequests(event)
    }
    return
  }

  const clientId = getClientId(event)

  // Los subpedidos del render SSR van a su propio cupo. Llevan la IP del visitante, así que
  // antes cada página gastaba de 2 a 5 lugares del cupo de 60 por minuto. Un rastreador a 20
  // páginas por minuto lo agotaba. El 18-12-2026 unas 8.600 páginas por día contestaron 429.
  // Una lectura del servidor MCP no es un render: sin esto, un lote de 5 daba 300 búsquedas por minuto.
  // Un visitante que mande el encabezado sólo consigue el cupo más bajo.
  if (isInProcessRequest(event.node.req) && !getHeader(event, MCP_READ_HEADER)) {
    if (clientId !== null && !renderLimiter.isAllowed(clientId)) {
      // Frenar a un buscador le cuesta páginas indexadas al sitio, y no hay registro de accesos que
      // lo muestre. La IP va recortada: alcanza para reconocer la red de un rastreador.
      if (renderLimiter.firstRejection(clientId)) {
        console.warn(`[rate-limit] cupo de render agotado: red ${networkOf(clientId)}, agente ${(getHeader(event, 'user-agent') ?? 'sin agente').slice(0, 160)}`)
      }
      throw tooManyRequests(event)
    }
    return
  }

  // Internal SSR render traffic (loopback / no forwarded IP): never limit — see getClientId.
  if (clientId === null) {
    return
  }

  const limiter = getRateLimiter(event.node.req.url)

  if (!limiter.isAllowed(clientId)) {
    throw tooManyRequests(event)
  }
})
