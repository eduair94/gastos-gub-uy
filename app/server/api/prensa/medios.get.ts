import { defineEventHandler } from 'h3'
import { OUTLETS } from '../../../../shared/press/outlets'
import { connectToDatabase } from '../../utils/database'
import { PressItemModel, PressOutletModel } from '../../utils/models'

/** Los medios que lee el archivo y cómo anda cada lector. */
export default defineEventHandler(async () => {
  await connectToDatabase()
  const [states, counts] = await Promise.all([
    PressOutletModel.find({}, { _id: 0, outletId: 1, since: 1, lastOkAt: 1 }).lean(),
    PressItemModel.aggregate<{ _id: string, items: number }>([{ $group: { _id: '$outletId', items: { $sum: 1 } } }]).option({ maxTimeMS: 5000 }),
  ])
  const stateOf = new Map(states.map(s => [s.outletId, s]))
  const itemsOf = new Map(counts.map(c => [c._id, c.items]))

  return {
    success: true,
    data: {
      outlets: OUTLETS.map(({ id, name, type }) => ({
        id, name, type,
        items: itemsOf.get(id) ?? 0,
        since: stateOf.get(id)?.since ?? null,
        lastReadAt: stateOf.get(id)?.lastOkAt ?? null,
      })),
    },
  }
})
