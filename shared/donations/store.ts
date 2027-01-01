import { DonationModel } from '../models/donation'
import type { DonationStore } from './settle'

/** El almacén real de los aportes. Quien lo usa abre antes la conexión. */
export const donationStore: DonationStore = {
  async touch(id) {
    await DonationModel.updateOne({ _id: id }, { $set: { checkedAt: new Date() } })
  },
  async move(id, from, to, paymentId) {
    const result = await DonationModel.updateOne(
      { _id: id, status: { $in: [...from] } },
      { $set: { status: to, paymentId, ...(to === 'paid' ? { paidAt: new Date() } : {}) } },
    )
    return result.modifiedCount === 1
  },
}
