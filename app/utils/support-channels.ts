// Las vías para apoyar el sitio. Una sola lista: la tarjeta del corazón
// (DonationCard) y el formulario de /apoyar (DonationForm) leen de acá.
import type { DonationProvider } from '#shared/donations/donation'

export const REPO_URL = 'https://github.com/eduair94/gastos-gub-uy'

export const CONTACT_EMAIL = 'shellixs750@gmail.com'

export interface DonationChannel {
  provider: DonationProvider
  /** Nombre visible. No se traduce: es una marca. */
  label: string
  /** Clave i18n de la moneda en que cobra. */
  currencyKey: string
  icon: string
  /** La página externa que se ofrece mientras el servidor no tiene credenciales de este medio. */
  link: {
    /** Valor de `provider` en `donate_click`. No lo renombres sin revisar los informes de GA4. */
    provider: 'mercadopago' | 'kofi'
    label: string
    noteKey: string
    url: string
  }
}

export const DONATION_CHANNELS: readonly DonationChannel[] = [
  {
    provider: 'mercadopago',
    label: 'Mercado Pago',
    currencyKey: 'support.pesos',
    icon: 'mdi-credit-card-outline',
    link: {
      provider: 'mercadopago',
      label: 'Mercado Pago',
      noteKey: 'support.channelMpNote',
      url: 'https://mpago.la/19j46vX',
    },
  },
  {
    provider: 'paypal',
    label: 'PayPal',
    currencyKey: 'support.dollars',
    icon: 'mdi-currency-usd',
    link: {
      provider: 'kofi',
      label: 'Ko-fi · PayPal',
      noteKey: 'support.channelKofiNote',
      url: 'https://ko-fi.com/cambio_uruguay',
    },
  },
] as const
