/**
 * Lo que comparten las rutas de `api/donations/`: los clientes de pago, el correo al dueño y los topes.
 * Las reglas de un aporte están en shared/donations/.
 */
import { createDonationClients, DONATION_ENV, type DonationClients } from '../../../shared/donations/providers'
import { donationEmail, type SettleDeps } from '../../../shared/donations/settle'
import { donationStore } from '../../../shared/donations/store'
import { loadRepoEnvKeys } from '../../../shared/utils/repo-env'
import { createSiteMailer, feedbackDestination, FixedWindow } from './site-feedback'

let clients: DonationClients | null = null

/** El deploy escribe las claves en el `.env` de la raíz y el dashboard arranca desde `app/`. */
export function donationClients(): DonationClients {
  if (!clients) {
    loadRepoEnvKeys(DONATION_ENV)
    clients = createDonationClients()
  }
  return clients
}

/** La dirección pública del sitio, sin la barra final. */
export function donationSiteUrl(): string {
  return String(useRuntimeConfig().public.siteUrl).replace(/\/+$/, '')
}

const mailer = createSiteMailer()

export function settleDeps(): SettleDeps {
  return {
    clients: donationClients(),
    store: donationStore,
    async onPaid(donation, payment) {
      const sent = await mailer?.send({ to: feedbackDestination(), ...donationEmail(donation, payment, donationSiteUrl()) })
      if (sent && !sent.ok) throw new Error(sent.error ?? 'correo sin enviar')
    },
  }
}

/** Cada aporte abre una página en el proveedor. El tope total frena a quien cambia de IP. */
const perMinute = new FixedWindow(6, 60_000)
const perDay = new FixedWindow(40, 86_400_000)
const total = new FixedWindow(300, 3_600_000)

export function mayOpenDonation(visitor: string | null, now = Date.now()): boolean {
  const key = visitor ?? 'local'
  return perMinute.hit(key, now) && perDay.hit(key, now) && total.hit('all', now)
}
