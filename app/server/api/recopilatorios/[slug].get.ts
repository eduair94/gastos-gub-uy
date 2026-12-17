import { createError, defineEventHandler, getRouterParam } from 'h3'
import { CROSS_REFERENCE_META, requireDatabase, runCrossReference } from '../../utils/cross-reference'
import { getRecopDef, listRecopDefs, recopToQueryParams } from '../../utils/recopilatorios'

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
  const crossRef = await runCrossReference(recopToQueryParams(def.query), { ledgerLimit: 40 })

  // Related = the other compilations, for lateral navigation.
  const related = listRecopDefs()
    .filter(r => r.slug !== def.slug)
    .map(r => ({ slug: r.slug, emoji: r.emoji, es: r.es, en: r.en }))

  return {
    success: true,
    data: {
      slug: def.slug,
      emoji: def.emoji,
      period: def.period ?? null,
      es: def.es,
      en: def.en,
      ...crossRef,
      related,
      meta: CROSS_REFERENCE_META,
    },
  }
})
