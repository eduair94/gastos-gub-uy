import { defineEventHandler } from 'h3'
import { requireDatabase } from '../../utils/cross-reference'
import { listRecopDefs, recopCrossReference, recopPeriod } from '../../utils/recopilatorios'

/** La portada de los recopilatorios: una tarjeta por evento con el total de su ficha. */
export default defineEventHandler(async () => {
  await requireDatabase()
  const items = await Promise.all(listRecopDefs().map(async (def) => {
    const { kpis, byYear } = await recopCrossReference(def)
    return {
      slug: def.slug,
      emoji: def.emoji,
      period: recopPeriod(byYear),
      es: def.es,
      en: def.en,
      total: kpis.total,
      count: kpis.count,
    }
  }))
  return { success: true, data: { items } }
})
