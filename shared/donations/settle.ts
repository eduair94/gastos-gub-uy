/**
 * Un solo camino para asentar un aporte: la vuelta del pago, el aviso de Mercado Pago y el job.
 *
 * TRAMPA: nada de lo que manda el navegador o un aviso cambia un aporte. Sólo cuenta un pago leído
 * del proveedor, con la referencia, la moneda y el monto del aporte guardado.
 */
import { emailFacts, emailPage, emailParagraph, escapeHtml } from '../email/layout'
import { DONATION_FROM, type DonationStatus } from './donation'
import type { DonationClients, DonationOrder, ProviderPayment } from './providers'

export interface StoredDonation extends DonationOrder {
  status: DonationStatus
}

export interface DonationStore {
  /** Anota que se le preguntó al proveedor. */
  touch(id: string): Promise<void>
  /** Cambia el estado si el actual está en `from`. Devuelve true sólo a quien hizo el cambio. */
  move(id: string, from: readonly DonationStatus[], to: DonationStatus, paymentId: string): Promise<boolean>
}

export interface SettleDeps {
  clients: DonationClients
  store: DonationStore
  /** Corre una vez por aporte, cuando se acredita. Si falla, el aporte queda asentado igual. */
  onPaid: (donation: DonationOrder, payment: ProviderPayment) => Promise<void>
}

/** Un aporte puede tener varios intentos: cuenta el mejor. */
const BEST: readonly ProviderPayment['status'][] = ['paid', 'pending', 'refunded', 'rejected']

export function matchesDonation(donation: DonationOrder, payment: ProviderPayment): boolean {
  return payment.donationId === donation._id
    && payment.currency === donation.currency
    && Math.abs(payment.amount - donation.amount) < 0.005
}

/** Asienta los pagos leídos. Devuelve el estado que queda. */
export async function applyPayments(
  donation: StoredDonation,
  payments: readonly ProviderPayment[],
  deps: Pick<SettleDeps, 'store' | 'onPaid'>,
): Promise<DonationStatus> {
  const own = payments.filter((payment) => {
    if (matchesDonation(donation, payment)) return true
    console.error(`[donations] ${payment.id} no coincide con el aporte ${donation._id}: no lo asiento`)
    return false
  })
  const paid = own.filter(p => p.status === 'paid')
  if (paid.length > 1) {
    console.error(`[donations] el aporte ${donation._id} se cobró más de una vez: ${paid.map(p => p.id).join(', ')}`)
  }
  // Un cupón sin pagar no puede tapar la devolución de un aporte acreditado.
  const counted = donation.status === 'paid' ? own.filter(p => p.status !== 'pending') : own
  const payment = BEST.map(status => counted.find(p => p.status === status)).find(Boolean)
  if (!payment || payment.status === donation.status) return donation.status

  const moved = await deps.store.move(donation._id, DONATION_FROM[payment.status], payment.status, payment.id)
  if (moved && payment.status === 'paid') {
    await deps.onPaid(donation, payment).catch((error: unknown) => {
      console.error(`[donations] el aviso del aporte ${donation._id} falló:`, error instanceof Error ? error.message : error)
    })
  }
  // Otro proceso pudo asentarlo antes: un pago acreditado vale igual para quien pregunta.
  return moved || payment.status === 'paid' ? payment.status : donation.status
}

/** Le pregunta al proveedor cómo está un aporte y lo asienta. */
export async function settleDonation(donation: StoredDonation, deps: SettleDeps): Promise<DonationStatus> {
  const client = deps.clients[donation.provider]
  if (!client) return donation.status
  await deps.store.touch(donation._id)
  return applyPayments(donation, await client.payments(donation), deps)
}

/** El aviso al dueño. Sin datos de quien aporta: están en el panel del proveedor. */
export function donationEmail(
  donation: DonationOrder,
  payment: ProviderPayment,
  siteUrl: string,
): { subject: string, text: string, html: string } {
  const provider = donation.provider === 'paypal' ? 'PayPal' : 'Mercado Pago'
  const amount = `${donation.currency === 'USD' ? 'US$' : '$'} ${donation.amount}`
  const subject = `Aporte de ${amount} por ${provider}`
  const intro = 'Se acreditó un aporte en Con la tuya. El monto es antes de la comisión del proveedor.'
  const rows: [string, string][] = [
    ['Monto', amount],
    ['Medio', provider],
    ['Número de pago', payment.id.replace(/^..:/, '')],
    ['Aporte', donation._id],
  ]
  return {
    subject,
    text: [intro, '', ...rows.map(([k, v]) => `${k}: ${v}`)].join('\n'),
    html: emailPage({
      title: subject,
      preheader: intro,
      body: emailParagraph(escapeHtml(intro)) + emailFacts(rows),
      foot: 'Quién aportó figura en el panel del proveedor. El sitio no lo guarda.',
      appBaseUrl: siteUrl,
    }),
  }
}
