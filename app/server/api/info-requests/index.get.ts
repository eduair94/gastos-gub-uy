import { defineEventHandler, getQuery, setResponseHeader } from 'h3'
import { PUBLIC_STATUSES } from '../../../../shared/info-requests/state'
import { LEDGER_GROUPS, type RequestLedger } from '../../../../shared/info-requests/views'
import { type IInfoRequest, InfoRequestModel } from '../../../../shared/models/info_request'
import { connectToDatabase } from '../../utils/database'
import { LEDGER_FIELDS, ledgerIndex, type LedgerIndexRow, ledgerRequest } from '../../utils/info-request-ledger'

const LIMIT = 20

/**
 * El historial de los pedidos de información que envió el sitio.
 *
 * `no-store`: una respuesta o una nota que el dueño frena no puede seguir en una caché.
 */
export default defineEventHandler(async (event): Promise<{ success: true, data: RequestLedger }> => {
  setResponseHeader(event, 'Cache-Control', 'no-store')
  const query = getQuery(event)
  const now = new Date()
  const page = Math.min(10_000, Math.max(1, Number.parseInt(String(query.page ?? '1'), 10) || 1))
  const group = LEDGER_GROUPS.find(g => g === String(query.status ?? ''))
  const authority = String(query.authority ?? '').slice(0, 20) || undefined

  await connectToDatabase()
  const index = await InfoRequestModel
    .find({ status: { $in: PUBLIC_STATUSES }, sentAt: { $ne: null } }, LEDGER_FIELDS).maxTimeMS(5000).lean<LedgerIndexRow[]>()
  const { ids, ...summary } = ledgerIndex(index, { group, authority, page, limit: LIMIT }, now)
  const rows = await InfoRequestModel.find({ _id: { $in: ids } }, { body: 0, title: 0, address: 0, mail: 0 }).maxTimeMS(5000).lean<(IInfoRequest & { _id: unknown })[]>()
  const byId = new Map(rows.map(row => [String(row._id), row]))
  return {
    success: true,
    data: { ...summary, requests: ids.flatMap(id => byId.has(id) ? ledgerRequest(byId.get(id)!, now) ?? [] : []) },
  }
})
