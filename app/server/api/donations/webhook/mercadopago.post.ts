import { createError, defineEventHandler, getQuery, readBody, setResponseHeader } from 'h3'
import { isDonationId } from '../../../../../shared/donations/donation'
import { mpNotifiedPaymentId, ProviderError } from '../../../../../shared/donations/providers'
import { applyPayments } from '../../../../../shared/donations/settle'
import { DonationModel } from '../../../../../shared/models/donation'
import { connectToDatabase } from '../../../utils/database'
import { donationClients, settleDeps } from '../../../utils/donations'

// El aviso de Mercado Pago. Cualquiera puede mandar uno, así que es sólo una pista: el pago se relee con
// nuestra clave y esa lectura es la que cuenta. Por eso no hace falta comprobar la firma.
// Un aviso que no es nuestro se contesta 200: con otra respuesta, Mercado Pago lo repite durante días.
export default defineEventHandler(async (event) => {
  setResponseHeader(event, 'cache-control', 'no-store')
  const client = donationClients().mercadopago
  if (!client) throw createError({ statusCode: 503, statusMessage: 'Provider not configured' })

  const paymentId = mpNotifiedPaymentId(getQuery(event), await readBody(event).catch(() => null))
  if (!paymentId) return { ok: true }
  try {
    const payment = await client.payment(paymentId)
    if (!payment || !isDonationId(payment.donationId)) return { ok: true }
    await connectToDatabase()
    const donation = await DonationModel.findById(payment.donationId).lean()
    if (donation) {
      // El aviso habla de un intento. Un rechazo no puede tapar el cupón pendiente ni el otro pago acreditado.
      // El buscador se atrasa: por eso se suma el pago del aviso.
      const all = await client.payments(donation)
      await applyPayments(donation, all.some(p => p.id === payment.id) ? all : [payment, ...all], settleDeps())
    }
    return { ok: true }
  }
  catch (error) {
    if (error instanceof ProviderError && error.status === 404) return { ok: true }
    // Un 500 hace que Mercado Pago lo mande otra vez, que es lo que hace falta.
    throw createError({ statusCode: 500, statusMessage: 'Retry later', cause: error })
  }
})
