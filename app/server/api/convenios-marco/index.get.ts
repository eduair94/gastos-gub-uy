import { createError, defineEventHandler } from 'h3'
import { daysOfValidity } from '../../../../shared/framework-agreements'
import { FrameworkAgreementModel } from '../../../../shared/models/framework_agreement'
import { OpenCallModel } from '../../../../shared/models/open_call'
import { sourceClock } from '../../../../shared/utils/deadline'
import { connectToDatabase } from '../../utils/database'
import { TOO_SLOW, within } from '../../utils/within'

/** La página espera esta respuesta para salir. Sin base, el driver tarda diez segundos en rendirse. */
const WAIT_MS = 4000

async function load(now: Date) {
  await connectToDatabase()
  return Promise.all([
    FrameworkAgreementModel.find().select('-_id -__v').sort({ validUntil: 1 }).lean(),
    OpenCallModel.find({
      'status': { $in: ['open', 'clarification', 'amended'] },
      'tenderPeriod.endDate': { $gte: sourceClock(now) },
      'procurementMethodDetails': 'Convenio Marco',
    }).select('-_id compraId title description buyer.name tenderPeriod.endDate').sort({ 'tenderPeriod.endDate': 1 }).limit(20).lean(),
  ])
}

/**
 * Los convenios marco con su vigencia, y los llamados abiertos para entrar en uno nuevo.
 *
 * Los convenios los escribe `src/jobs/refresh-framework-agreements.ts` una vez por día.
 */
export default defineEventHandler(async () => {
  const now = new Date()
  try {
    const loaded = await within(load(now), WAIT_MS)
    if (loaded === TOO_SLOW) throw new Error('la base no contesta')
    const [agreements, calls] = loaded
    if (!agreements.length) throw new Error('framework_agreements está vacía')
    return {
      success: true,
      data: {
        checkedAt: new Date(Math.max(...agreements.map(a => a.checkedAt.getTime()))).toISOString(),
        agreements: agreements.map(({ checkedAt: _checkedAt, ...a }) => ({
          ...a,
          daysLeft: daysOfValidity(a.validUntil, now),
          sourceUrl: `https://www.comprasestatales.gub.uy/consultas/detalle/id/${a.compraId}`,
        })),
        calls: calls.map(c => ({
          compraId: c.compraId, title: c.description || c.title, buyer: c.buyer?.name ?? null, endDate: c.tenderPeriod?.endDate ?? null,
        })),
      },
    }
  }
  catch (error) {
    throw createError({ statusCode: 503, statusMessage: 'Los convenios marco no están disponibles', cause: error })
  }
})
