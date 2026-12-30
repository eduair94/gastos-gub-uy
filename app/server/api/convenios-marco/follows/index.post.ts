import { createError, defineEventHandler, readBody } from 'h3'
import { agreementSeen } from '../../../../../shared/framework-agreements'
import { AgreementFollowModel } from '../../../../../shared/models/agreement_follow'
import { FrameworkAgreementModel } from '../../../../../shared/models/framework_agreement'
import { requireWrite } from '../../../utils/auth'
import { connectToDatabase } from '../../../utils/database'

/** Pide aviso del vencimiento de un convenio marco. */
export default defineEventHandler(async (event) => {
  const user = requireWrite(event)
  const body = await readBody<{ compraId?: string }>(event)
  const compraId = String(body?.compraId ?? '').trim()
  if (!compraId) throw createError({ statusCode: 400, statusMessage: 'Falta compraId' })

  await connectToDatabase()
  const agreement = await FrameworkAgreementModel.findOne({ compraId }).select('validUntil').lean()
  if (!agreement) throw createError({ statusCode: 404, statusMessage: 'Convenio marco no encontrado' })

  await AgreementFollowModel.updateOne(
    { userId: user.uid, compraId },
    { $setOnInsert: { seen: agreementSeen(agreement.validUntil, new Date()) } },
    { upsert: true },
  )
  return { success: true }
})
