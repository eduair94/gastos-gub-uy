/**
 * Mercado Pago (Checkout Pro) y PayPal (Orders v2) por su API HTTP, sin SDK.
 *
 * Cada cliente hace dos cosas: abre la página de pago de un aporte y dice cómo está. El estado sale
 * siempre de una lectura con nuestra clave.
 */
import type { DonationCurrency, DonationProvider, DonationStatus } from './donation'

const MP_API = 'https://api.mercadopago.com'
const TIMEOUT_MS = 15_000

export type Fetcher = typeof fetch
type Json = Record<string, any>

export interface DonationOrder {
  _id: string
  provider: DonationProvider
  amount: number
  currency: DonationCurrency
  /** El id de la orden en el proveedor. */
  providerRef?: string | null | undefined
}

/** Un pago leído del proveedor, en una sola forma. */
export interface ProviderPayment {
  /** `mp:<id>` o `pp:<id>`: sirve para buscarlo en el panel. */
  id: string
  donationId: string
  amount: number
  currency: string
  status: Exclude<DonationStatus, 'open'>
}

export interface CheckoutUrls {
  siteUrl: string
  /** Adónde vuelve la persona, con el id del aporte. */
  returnUrl: string
}

export interface ProviderClient {
  open(order: DonationOrder, urls: CheckoutUrls): Promise<{ ref: string, url: string }>
  /** Los pagos de un aporte. Una lista vacía significa que nadie pagó todavía. */
  payments(order: DonationOrder): Promise<ProviderPayment[]>
}

export interface MercadoPagoClient extends ProviderClient {
  payment(id: string): Promise<ProviderPayment | null>
}

/** La respuesta de un proveedor que no es 2xx. Nunca lleva la clave. */
export class ProviderError extends Error {
  constructor(readonly status: number, readonly issue: string, what: string) {
    super(`${what}: HTTP ${status}${issue ? ` ${issue}` : ''}`)
    this.name = 'ProviderError'
  }
}

async function request(fetcher: Fetcher, what: string, url: string, init: RequestInit = {}): Promise<Json> {
  const res = await fetcher(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) })
  const body = await res.json().catch(() => null) as Json | null
  if (!res.ok) {
    throw new ProviderError(res.status, String(body?.details?.[0]?.issue ?? body?.error ?? body?.name ?? ''), what)
  }
  return body ?? {}
}

// ── Mercado Pago ────────────────────────────────────────────────────────────

const MP_STATUS: Record<string, ProviderPayment['status']> = {
  approved: 'paid',
  // Hay un reclamo abierto y el dinero sigue acá.
  in_mediation: 'paid',
  pending: 'pending',
  in_process: 'pending',
  authorized: 'pending',
  rejected: 'rejected',
  cancelled: 'rejected',
  refunded: 'refunded',
  charged_back: 'refunded',
}

export function readMpPayment(raw: Json | null | undefined): ProviderPayment | null {
  const status = MP_STATUS[String(raw?.status)]
  const amount = Number(raw?.transaction_amount)
  if (!raw?.id || !status || typeof raw.external_reference !== 'string' || !Number.isFinite(amount)) return null
  return { id: `mp:${raw.id}`, donationId: raw.external_reference, amount, currency: String(raw.currency_id), status }
}

/** El id del pago que trae un aviso de Mercado Pago, o null si el aviso es de otra cosa. */
export function mpNotifiedPaymentId(query: Json, body: unknown): string | null {
  const b = (body && typeof body === 'object' ? body : {}) as Json
  if ((query.type ?? b.type ?? query.topic ?? b.topic) !== 'payment') return null
  const id = query['data.id'] ?? b.data?.id ?? query.id
  return (typeof id === 'string' || typeof id === 'number') && /^\d{1,20}$/.test(String(id)) ? String(id) : null
}

export function createMercadoPago(token: string, fetcher: Fetcher = fetch): MercadoPagoClient {
  const headers = { 'authorization': `Bearer ${token}`, 'content-type': 'application/json' }

  const payment = async (id: string) =>
    readMpPayment(await request(fetcher, 'mercadopago payment', `${MP_API}/v1/payments/${encodeURIComponent(id)}`, { headers }))

  return {
    payment,

    async open(order, { siteUrl, returnUrl }) {
      const res = await request(fetcher, 'mercadopago preference', `${MP_API}/checkout/preferences`, {
        method: 'POST',
        // El id del aporte es la clave: un pedido repetido no abre otra página de pago.
        headers: { ...headers, 'X-Idempotency-Key': order._id },
        body: JSON.stringify({
          items: [{
            id: 'aporte',
            title: 'Aporte a Con la tuya, contribuyente',
            description: 'Aporte único y voluntario. No se renueva solo.',
            category_id: 'donations',
            quantity: 1,
            unit_price: order.amount,
            currency_id: order.currency,
          }],
          external_reference: order._id,
          back_urls: { success: returnUrl, pending: returnUrl, failure: returnUrl },
          auto_return: 'approved',
          // `source_news=webhooks` evita recibir el mismo aviso también en el formato viejo.
          notification_url: `${siteUrl}/api/donations/webhook/mercadopago?source_news=webhooks`,
          statement_descriptor: 'CONLATUYA',
          payment_methods: { installments: 1 },
        }),
      })
      if (!res.id || !res.init_point) throw new Error('mercadopago preference: respuesta sin página de pago')
      return { ref: String(res.id), url: String(res.init_point) }
    },

    async payments(order) {
      const query = new URLSearchParams({ external_reference: order._id, sort: 'date_created', criteria: 'desc', limit: '20' })
      const res = await request(fetcher, 'mercadopago search', `${MP_API}/v1/payments/search?${query}`, { headers })
      const found: Json[] = Array.isArray(res.results) ? res.results : []
      // El buscador se atrasa: cada pago se relee por su id.
      const read = await Promise.all(found.map(p => payment(String(p.id))))
      return read.filter(p => p !== null)
    },
  }
}

// ── PayPal ──────────────────────────────────────────────────────────────────

const PP_STATUS: Record<string, ProviderPayment['status']> = {
  COMPLETED: 'paid',
  PARTIALLY_REFUNDED: 'paid',
  PENDING: 'pending',
  DECLINED: 'rejected',
  FAILED: 'rejected',
  REFUNDED: 'refunded',
  REVERSED: 'refunded',
}

function readPpOrder(raw: Json): ProviderPayment[] {
  const unit: Json = raw.purchase_units?.[0] ?? {}
  const captures: Json[] = Array.isArray(unit.payments?.captures) ? unit.payments.captures : []
  return captures.flatMap((c) => {
    const status = PP_STATUS[String(c.status)]
    const amount = Number(c.amount?.value)
    if (!c.id || !status || !Number.isFinite(amount)) return []
    const donationId = String(c.custom_id ?? unit.custom_id ?? unit.reference_id ?? '')
    return [{ id: `pp:${c.id}`, donationId, amount, currency: String(c.amount?.currency_code), status }]
  })
}

export function createPayPal(
  credentials: { clientId: string, clientSecret: string, sandbox: boolean },
  fetcher: Fetcher = fetch,
): ProviderClient {
  const api = credentials.sandbox ? 'https://api-m.sandbox.paypal.com' : 'https://api-m.paypal.com'
  let token: { value: string, until: number } | null = null

  async function accessToken(): Promise<string> {
    if (token && token.until > Date.now()) return token.value
    const res = await request(fetcher, 'paypal token', `${api}/v1/oauth2/token`, {
      method: 'POST',
      headers: {
        'authorization': `Basic ${Buffer.from(`${credentials.clientId}:${credentials.clientSecret}`).toString('base64')}`,
        'content-type': 'application/x-www-form-urlencoded',
      },
      body: 'grant_type=client_credentials',
    })
    // Un minuto de margen: una clave que vence en medio de un cobro es un cobro fallido.
    token = { value: String(res.access_token), until: Date.now() + (Number(res.expires_in) - 60) * 1000 }
    return token.value
  }

  async function call(what: string, path: string, init: { method?: string, body?: string, requestId?: string } = {}) {
    return request(fetcher, `paypal ${what}`, `${api}${path}`, {
      method: init.method ?? 'GET',
      headers: {
        'authorization': `Bearer ${await accessToken()}`,
        'content-type': 'application/json',
        // Con la misma clave, PayPal repite la primera respuesta y no cobra otra vez.
        ...(init.requestId ? { 'PayPal-Request-Id': init.requestId } : {}),
      },
      ...(init.body ? { body: init.body } : {}),
    })
  }

  return {
    async open(order, { returnUrl }) {
      const cancel = new URL(returnUrl)
      cancel.searchParams.set('cancelado', '1')
      const res = await call('order', '/v2/checkout/orders', {
        method: 'POST',
        requestId: order._id,
        body: JSON.stringify({
          intent: 'CAPTURE',
          purchase_units: [{
            reference_id: order._id,
            custom_id: order._id,
            description: 'Aporte a Con la tuya, contribuyente',
            soft_descriptor: 'CONLATUYA',
            amount: { currency_code: order.currency, value: order.amount.toFixed(2) },
          }],
          payment_source: {
            paypal: {
              experience_context: {
                brand_name: 'Con la tuya, contribuyente',
                shipping_preference: 'NO_SHIPPING',
                user_action: 'PAY_NOW',
                return_url: returnUrl,
                cancel_url: cancel.href,
              },
            },
          },
        }),
      })
      const url = res.links?.find((l: Json) => l.rel === 'payer-action' || l.rel === 'approve')?.href
      if (!res.id || !url) throw new Error('paypal order: respuesta sin página de pago')
      return { ref: String(res.id), url: String(url) }
    },

    async payments(order) {
      if (!order.providerRef) return []
      const path = `/v2/checkout/orders/${encodeURIComponent(order.providerRef)}`
      let raw: Json
      try {
        raw = await call('order read', path)
      }
      catch (error) {
        // PayPal borra la orden que nadie aprobó.
        if (error instanceof ProviderError && error.status === 404) return []
        throw error
      }
      if (raw.status !== 'APPROVED') return readPpOrder(raw)
      try {
        // Esta respuesta viene resumida: después se relee la orden entera.
        await call('capture', `${path}/capture`, { method: 'POST', requestId: `${order._id}-capture`, body: '{}' })
      }
      catch (error) {
        if (!(error instanceof ProviderError) || error.status !== 422) throw error
        if (error.issue !== 'ORDER_ALREADY_CAPTURED') {
          // PayPal rechazó el medio de pago. No cobró nada.
          return [{ id: `pp:${order.providerRef}`, donationId: order._id, amount: order.amount, currency: order.currency, status: 'rejected' }]
        }
      }
      return readPpOrder(await call('order read', path))
    },
  }
}

// ── Configuración ───────────────────────────────────────────────────────────

/** Las variables que escribe el deploy (scripts/sync-donations-env.mjs). */
export const DONATION_ENV = ['MERCADOPAGO_ACCESS_TOKEN', 'PAYPAL_CLIENT_ID', 'PAYPAL_CLIENT_SECRET', 'PAYPAL_ENV'] as const

export interface DonationClients {
  mercadopago?: MercadoPagoClient | undefined
  paypal?: ProviderClient | undefined
}

/** Un cliente por proveedor con credenciales. El que no las tiene no se ofrece. */
export function createDonationClients(
  env: Record<string, string | undefined> = process.env,
  fetcher: Fetcher = fetch,
): DonationClients {
  const { MERCADOPAGO_ACCESS_TOKEN: mp, PAYPAL_CLIENT_ID: clientId, PAYPAL_CLIENT_SECRET: clientSecret } = env
  return {
    ...(mp ? { mercadopago: createMercadoPago(mp, fetcher) } : {}),
    ...(clientId && clientSecret
      ? { paypal: createPayPal({ clientId, clientSecret, sandbox: env.PAYPAL_ENV === 'sandbox' }, fetcher) }
      : {}),
  }
}
