/**
 * Las reglas de un aporte. Módulo PURO: lo usan el formulario de /apoyar, la API y el job.
 */

export type DonationProvider = 'mercadopago' | 'paypal'
export type DonationCurrency = 'UYU' | 'USD'

/**
 * `open`: nadie pagó todavía. `pending`: el proveedor espera el dinero (efectivo, revisión).
 * `refunded`: devuelto o contracargado.
 */
export type DonationStatus = 'open' | 'pending' | 'paid' | 'rejected' | 'refunded'

export interface DonationRule {
  currency: DonationCurrency
  min: number
  max: number
  presets: readonly number[]
}

/** Mercado Pago Uruguay cobra en pesos. PayPal no acepta pesos uruguayos. */
export const DONATION_RULES: Readonly<Record<DonationProvider, DonationRule>> = {
  mercadopago: { currency: 'UYU', min: 50, max: 50_000, presets: [200, 500, 1000, 2000] },
  // PayPal descuenta una comisión fija: un aporte de US$ 1 llega casi vacío.
  paypal: { currency: 'USD', min: 3, max: 1000, presets: [5, 10, 25, 50] },
}

export const DONATION_PROVIDERS = Object.keys(DONATION_RULES) as DonationProvider[]

export function isDonationProvider(value: unknown): value is DonationProvider {
  return typeof value === 'string' && (DONATION_PROVIDERS as string[]).includes(value)
}

/** Montos enteros dentro del rango. Un texto no es un monto. */
export function isDonationAmount(provider: DonationProvider, amount: unknown): amount is number {
  const { min, max } = DONATION_RULES[provider]
  return typeof amount === 'number' && Number.isInteger(amount) && amount >= min && amount <= max
}

/** El prefijo separa estos pagos de los de otros proyectos de la misma cuenta. */
const ID = /^clt-[0-9a-f]{32}$/

export function isDonationId(value: unknown): value is string {
  return typeof value === 'string' && ID.test(value)
}

/** Desde qué estados se llega a cada uno. Una lectura atrasada no puede deshacer un pago. */
export const DONATION_FROM: Readonly<Record<Exclude<DonationStatus, 'open'>, readonly DonationStatus[]>> = {
  pending: ['open', 'rejected'],
  rejected: ['open', 'pending'],
  paid: ['open', 'pending', 'rejected'],
  refunded: ['open', 'pending', 'rejected', 'paid'],
}

/**
 * ¿Ya no puede cambiar por un pago? Una página de Mercado Pago acepta otro intento después de un rechazo.
 * Una orden de PayPal rechazada no se cobra otra vez: quien quiere seguir abre un aporte nuevo.
 */
export function isDonationClosed({ provider, status }: { provider: DonationProvider, status: DonationStatus }): boolean {
  return status === 'paid' || status === 'refunded' || (status === 'rejected' && provider === 'paypal')
}

const MINUTE = 60_000
const HOUR = 60 * MINUTE
/** Un cupón de Abitab o RedPagos se paga días después. */
export const SETTLE_WINDOW_MS = 10 * 24 * HOUR
/** PayPal anula a las 3 horas una orden que nadie aprobó. */
const PAYPAL_OPEN_MS = 4 * HOUR

export interface DueDonation {
  provider: DonationProvider
  status: DonationStatus
  createdAt: Date
  checkedAt?: Date | null | undefined
}

/** ¿El job le pregunta ahora al proveedor? Cuanto más viejo el aporte, menos seguido. */
export function isSettleDue(donation: DueDonation, now: Date): boolean {
  if (isDonationClosed(donation)) return false
  const age = now.getTime() - donation.createdAt.getTime()
  if (age > SETTLE_WINDOW_MS) return false
  if (donation.provider === 'paypal' && donation.status === 'open' && age > PAYPAL_OPEN_MS) return false
  if (!donation.checkedAt) return true
  const wait = Math.min(6 * HOUR, Math.max(10 * MINUTE, age / 4))
  return now.getTime() - donation.checkedAt.getTime() >= wait
}
