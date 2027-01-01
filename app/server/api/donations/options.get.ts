import { defineEventHandler, setResponseHeader } from 'h3'
import { DONATION_PROVIDERS } from '../../../../shared/donations/donation'
import { donationClients } from '../../utils/donations'

// Los medios que tienen credenciales en este servidor. Con ninguno, /apoyar muestra los enlaces externos.
export default defineEventHandler((event) => {
  setResponseHeader(event, 'cache-control', 'no-store')
  const clients = donationClients()
  return { success: true, data: { providers: DONATION_PROVIDERS.filter(provider => clients[provider]) } }
})
