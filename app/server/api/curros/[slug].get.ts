import { createError, defineEventHandler, getRouterParam } from 'h3'
import { CROSS_REFERENCE_META, requireDatabase, runCrossReference } from '../../utils/cross-reference'
import { curroToQueryParams, getCurroDef, listCurroDefs } from '../../utils/curros'

/**
 * One curro, resolved live. Given a slug, it looks up the case and runs the
 * shared cross-reference (utils/cross-reference.ts): total, supplier mix, rubro
 * mix, a year trend and the ledger of contracts. This route adds the legal
 * status and the sources that make it a case.
 */
export default defineEventHandler(async (event) => {
  const slug = getRouterParam(event, 'slug') ?? ''
  const def = getCurroDef(slug)
  if (!def) {
    throw createError({ statusCode: 404, statusMessage: 'Curro not found' })
  }

  await requireDatabase()
  const crossRef = await runCrossReference(curroToQueryParams(def.query), { ledgerLimit: 40 })

  // Related = the other cases, for lateral navigation.
  const related = listCurroDefs()
    .filter(c => c.slug !== def.slug)
    .map(c => ({ slug: c.slug, emoji: c.emoji, status: c.status, es: { title: c.es.title }, en: { title: c.en.title } }))

  return {
    success: true,
    data: {
      slug: def.slug,
      emoji: def.emoji,
      period: def.period ?? null,
      status: def.status,
      amountReported: def.amountReported ?? null,
      investigationPath: def.investigationPath ?? null,
      es: def.es,
      en: def.en,
      sources: def.sources,
      ...crossRef,
      related,
      meta: {
        crossReferenceBasis: 'the DB set is what the state spent with the entities named in the case — a cross-reference, not a measure of wrongdoing',
        ...CROSS_REFERENCE_META,
      },
    },
  }
})
