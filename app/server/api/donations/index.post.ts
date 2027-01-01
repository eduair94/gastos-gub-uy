import { randomBytes } from 'node:crypto'
import { createError, defineEventHandler, readBody, setResponseHeader } from 'h3'
import { DONATION_RULES, isDonationAmount, isDonationProvider } from '../../../../shared/donations/donation'
import { DonationModel } from '../../../../shared/models/donation'
import { getClientId } from '../../middleware/rateLimit'
import { assertSameOrigin } from '../../utils/auth'
import { connectToDatabase } from '../../utils/database'
import { donationClients, donationSiteUrl, mayOpenDonation } from '../../utils/donations'
import { tooManyRequests } from '../../utils/too-many-requests'

// Abre un aporte: lo guarda y devuelve la página de pago del proveedor. No pide ni guarda datos personales.
export default defineEventHandler(async (event) => {
  setResponseHeader(event, 'cache-control', 'no-store')
  assertSameOrigin(event)

  const body = await readBody<{ provider?: unknown, amount?: unknown, locale?: unknown }>(event).catch(() => null)
  const provider = body?.provider
  const amount = body?.amount
  if (!isDonationProvider(provider)) throw createError({ statusCode: 400, statusMessage: 'Invalid donation: provider' })
  if (!isDonationAmount(provider, amount)) throw createError({ statusCode: 400, statusMessage: 'Invalid donation: amount' })

  const client = donationClients()[provider]
  if (!client) throw createError({ statusCode: 503, statusMessage: 'Provider not configured' })
  if (!mayOpenDonation(getClientId(event))) throw tooManyRequests(event, 60, 'Too many donations')

  await connectToDatabase()
  const order = { _id: `clt-${randomBytes(16).toString('hex')}`, provider, amount, currency: DONATION_RULES[provider].currency }
  await DonationModel.create({ ...order, status: 'open' })

  const siteUrl = donationSiteUrl()
  const returnUrl = `${siteUrl}${body?.locale === 'en' ? '/en' : ''}/apoyar?aporte=${order._id}`
  try {
    const { ref, url } = await client.open(order, { siteUrl, returnUrl })
    await DonationModel.updateOne({ _id: order._id }, { $set: { providerRef: ref } })
    return { success: true, data: { id: order._id, url } }
  }
  catch (error) {
    // Nadie vio una página de pago: el aporte no existe.
    await DonationModel.deleteOne({ _id: order._id, status: 'open' }).catch(() => {})
    throw createError({ statusCode: 502, statusMessage: 'Payment page not opened', cause: error })
  }
})
