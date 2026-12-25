import { defineEventHandler } from 'h3'
import { connectToDatabase } from '../../../utils/database'
import { WITHDRAWN_NOTES, withdrawalReason } from '../../../../../shared/daily/withdrawn'
import type { WithdrawalReason } from '../../../../../shared/daily/withdrawn'
import { DailyInvestigationModel } from '../../../../../shared/models/daily_investigation'

/** Las notas diarias retiradas, por motivo. Nombra de quién hablaba cada una, sin su título ni su cifra. */
export default defineEventHandler(async () => {
  await connectToDatabase()
  const notes = await DailyInvestigationModel.find({ status: 'published', ...WITHDRAWN_NOTES })
    .select('slug dayKey lane subjectLabel')
    .sort({ dayKey: -1, _id: -1 })
    .lean()

  const groups = new Map<WithdrawalReason, Array<{ slug: string, dayKey: string, subject: string }>>()
  for (const note of notes) {
    const reason = withdrawalReason(note)
    if (!reason) continue
    const group = groups.get(reason) ?? []
    group.push({ slug: note.slug, dayKey: note.dayKey, subject: note.subjectLabel })
    groups.set(reason, group)
  }
  return {
    success: true,
    data: {
      total: notes.length,
      groups: [...groups].map(([reason, items]) => ({ reason, items })),
    },
  }
})
