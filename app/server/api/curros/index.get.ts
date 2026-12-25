import { defineEventHandler } from 'h3'
import { requireDatabase } from '../../utils/cross-reference'
import { curroCrossReference, listCurroDefs } from '../../utils/curros'

/**
 * La portada de los curros: una tarjeta por caso con el total de su ficha, su estado judicial y sus fuentes.
 *
 * El total es lo que el Estado adjudicó a las empresas que nombra el caso. No mide ninguna irregularidad:
 * la ficha lo explica en su `caveat`.
 */
async function summarize(def: ReturnType<typeof listCurroDefs>[number]) {
  const { kpis } = await curroCrossReference(def)
  return {
    slug: def.slug,
    emoji: def.emoji,
    period: def.period ?? null,
    status: def.status,
    amountReported: def.amountReported ?? null,
    investigationPath: def.investigationPath ?? null,
    sourceCount: def.sources.length,
    sources: def.sources,
    es: { title: def.es.title, dek: def.es.dek, statusNote: def.es.statusNote },
    en: { title: def.en.title, dek: def.en.dek, statusNote: def.en.statusNote },
    total: kpis.total,
    count: kpis.count,
  }
}

export default defineEventHandler(async () => {
  await requireDatabase()
  const items = await Promise.all(listCurroDefs().map(summarize))
  return { success: true, data: { items, count: items.length } }
})
