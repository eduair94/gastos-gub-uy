import { defineEventHandler, getQuery } from 'h3'
import { connectToDatabase } from '../../../utils/database'
import { ReleaseModel } from '../../../../../shared/models/release'
import { readChanges } from '../../../utils/changes-feed'
import { awardUrl, supplierIdSpellings, toNumberOrNull } from '../../../utils/query'

/**
 * Las adjudicaciones que el sitio registró después de `since`. Ver utils/changes-feed.ts.
 *
 * El reloj es `_id` y no `date`. La fecha de la adjudicación es anterior a su llegada: una compra de
 * las 9 que entra a las 15 quedaba atrás de un cursor de las 12. Medido en producción: 6 a 50 ms.
 */
const PROJECTION = 'id ocid date sourceYear buyer awards.suppliers awards.date awards.title amount.primaryAmount amount.primaryCurrency tender.title'

export default defineEventHandler(async (event) => {
  const q = getQuery(event)

  const filter: Record<string, unknown> = { tag: 'award' }
  // Todas las grafías del RUT: el feed cambió `R/…` por `R…` en 2025 y las compras nuevas usan la segunda.
  if (typeof q.supplierId === 'string' && q.supplierId) {
    filter['awards.suppliers.id'] = { $in: supplierIdSpellings(q.supplierId) }
  }
  if (typeof q.buyerId === 'string' && q.buyerId) filter['buyer.id'] = q.buyerId
  const minAmount = toNumberOrNull(q.minAmount)
  if (minAmount !== null) filter['amount.primaryAmount'] = { $gte: minAmount }

  await connectToDatabase()
  const page = await readChanges<{ _id: unknown, ocid?: string }>(ReleaseModel, {
    query: q, clock: '_id', filter, projection: PROJECTION,
  })
  return { ...page, data: page.data.map(r => ({ ...r, sourceUrl: r.ocid ? awardUrl(r.ocid) : null })) }
})
