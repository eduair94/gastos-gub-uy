// Las vías para apoyar el sitio. Una sola lista: la tarjeta del corazón
// (DonationCard) y la página /apoyar leen de acá, así un link cambia en un lugar.
//
// `provider` viaja a GA4 como parámetro de `donate_click`. No lo renombres sin
// revisar los informes: es la clave que separa Mercado Pago de Ko-fi.

export const REPO_URL = 'https://github.com/eduair94/gastos-gub-uy'

export const CONTACT_EMAIL = 'shellixs750@gmail.com'

export interface DonationChannel {
  /** Valor de `provider` en el evento `donate_click`. */
  provider: 'mercadopago' | 'kofi'
  /** Nombre visible. No se traduce: es una marca. */
  label: string
  /** Clave i18n de la línea que explica qué medios de pago acepta. */
  noteKey: string
  url: string
  icon: string
}

export const DONATION_CHANNELS: readonly DonationChannel[] = [
  {
    provider: 'mercadopago',
    label: 'Mercado Pago',
    noteKey: 'support.channelMpNote',
    url: 'https://mpago.la/19j46vX',
    icon: 'mdi-credit-card-outline',
  },
  {
    provider: 'kofi',
    label: 'Ko-fi · PayPal',
    noteKey: 'support.channelKofiNote',
    url: 'https://ko-fi.com/cambio_uruguay',
    icon: 'mdi-currency-usd',
  },
] as const
