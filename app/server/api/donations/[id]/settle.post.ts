import { createError, defineEventHandler, getRouterParam, setResponseHeader } from 'h3'
import { isDonationId } from '../../../../../shared/donations/donation'
import { settleDonation } from '../../../../../shared/donations/settle'
import { DonationModel } from '../../../../../shared/models/donation'
import { assertSameOrigin } from '../../../utils/auth'
import { connectToDatabase } from '../../../utils/database'
import { settleDeps } from '../../../utils/donations'

/** Recargar la página no le pregunta al proveedor cada vez. */
const ASK_AGAIN_MS = 3_000

// La persona volvió del pago: se le pregunta al proveedor cómo está. En PayPal, esta lectura también cobra
// la orden aprobada. Es POST porque escribe.
export default defineEventHandler(async (event) => {
  setResponseHeader(event, 'cache-control', 'no-store')
  assertSameOrigin(event)
  const id = getRouterParam(event, 'id')
  if (!isDonationId(id)) throw createError({ statusCode: 404, statusMessage: 'Donation not found' })

  await connectToDatabase()
  const donation = await DonationModel.findById(id).lean()
  if (!donation) throw createError({ statusCode: 404, statusMessage: 'Donation not found' })

  let status = donation.status
  const settled = status === 'paid' || status === 'refunded'
  const justAsked = donation.checkedAt && Date.now() - donation.checkedAt.getTime() < ASK_AGAIN_MS
  if (!settled && !justAsked) {
    try {
      status = await settleDonation(donation, settleDeps())
    }
    catch (error) {
      throw createError({ statusCode: 502, statusMessage: 'Provider did not answer', cause: error })
    }
  }
  return {
    success: true,
    data: { status, provider: donation.provider, amount: donation.amount, currency: donation.currency },
  }
})
