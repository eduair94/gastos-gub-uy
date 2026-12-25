import { createError, defineEventHandler, getRouterParam } from 'h3'
import { CROSS_REFERENCE_META, requireDatabase } from '../../utils/cross-reference'
import { getRecopDef, listRecopDefs, recopCrossReference, recopPeriod } from '../../utils/recopilatorios'

/**
 * One recopilatorio, resolved live. Given a slug, it looks up the saved query
 * and runs the shared cross-reference (utils/cross-reference.ts): the event's
 * total, supplier mix, rubro mix, a year trend and the ledger of contracts.
 * These events are single-currency (UYU), so the rubro mix needs no split.
 */
export default defineEventHandler(async (event) => {
  const slug = getRouterParam(event, 'slug') ?? ''
  const def = getRecopDef(slug)
  if (!def) {
    throw createError({ statusCode: 404, statusMessage: 'Recopilatorio not found' })
  }

  await requireDatabase()
  const crossRef = await recopCrossReference(def)

  // Related = the other compilations, for lateral navigation.
  const related = listRecopDefs()
    .filter(r => r.slug !== def.slug)
    .map(r => ({ slug: r.slug, emoji: r.emoji, es: r.es, en: r.en }))

  return {
    success: true,
    data: {
      slug: def.slug,
      emoji: def.emoji,
      period: recopPeriod(crossRef.byYear),
      es: def.es,
      en: def.en,
      ...crossRef,
      related,
      meta: { ...CROSS_REFERENCE_META, amountBasis: 'only the lines of each purchase that name the event' },
    },
  }
})
