import { createError, defineEventHandler, getRouterParam } from 'h3'
import { casoExplorerQuery, casoToQueryParams, getAnyCasoDef, getCasoTheme, listAllCasoDefsByTheme } from '../../utils/casos'
import { CROSS_REFERENCE_META, requireDatabase, runCrossReference } from '../../utils/cross-reference'

/**
 * One caso, resolved live.
 *
 * Two shapes come out of here, and which one you get is the point of the page:
 *
 *   • The caso HAS a query → the shared cross-reference (utils/cross-reference.ts)
 *     with the buyer mix added: totals, who got paid, who paid, what it bought,
 *     a year trend and a ledger.
 *   • The caso has NO query → `crossRef: null`. That is not a failure. Most of
 *     the largest questioned spending in Uruguay (PPPs, fideicomisos, the
 *     ROU–UPM contract, own-budget execution by state companies) never reaches
 *     the OCDS Compras Estatales feed, and a page that invented a number for it
 *     would be lying. The client renders the absence, with `feedCoverage`
 *     explaining which channel the money took instead.
 *
 * The database is only touched in the first case, so a dossier on an off-feed
 * contract renders with no Mongo round-trip at all.
 */

/** Roughly a quarter of what proxies and browsers tolerate in a URL. */
const MAX_EXPLORER_QUERY_CHARS = 1800

function explorerQueryLength(q: Record<string, string>): number {
  return Object.entries(q).reduce((n, [k, v]) => n + k.length + v.length + 2, 0)
}

export default defineEventHandler(async (event) => {
  const slug = getRouterParam(event, 'slug') ?? ''
  // Busca primero en lo curado, que no toca la base, y sólo después en lo derivado.
  // Una falla de la base no es una ficha que falta: con un 404 Google la saca del índice.
  const def = await getAnyCasoDef(slug).catch((cause: unknown) => {
    throw createError({ statusCode: 503, statusMessage: 'Case lookup failed', cause })
  })
  if (!def) {
    throw createError({ statusCode: 404, statusMessage: 'Caso not found' })
  }

  const theme = getCasoTheme(def.theme)

  // Lateral navigation: theme siblings first (they share the reader's current
  // question), then any explicit `related` from other themes.
  const siblings = (await listAllCasoDefsByTheme(def.theme)).filter(c => c.slug !== def.slug)
  const explicit = (await Promise.all((def.related ?? []).map(s => getAnyCasoDef(s).catch(() => null))))
    .filter((c): c is NonNullable<typeof c> => Boolean(c) && c!.slug !== def.slug && c!.theme !== def.theme)
  const related = [...siblings, ...explicit].slice(0, 8).map(c => ({
    slug: c.slug,
    emoji: c.emoji,
    theme: c.theme,
    status: c.status,
    statusKind: c.statusKind,
    es: { title: c.es.title },
    en: { title: c.en.title },
  }))

  const base = {
    slug: def.slug,
    emoji: def.emoji,
    theme: def.theme,
    themeMeta: theme ? { key: theme.key, emoji: theme.emoji, es: theme.es, en: theme.en } : null,
    period: def.period ?? null,
    statusKind: def.statusKind,
    status: def.status,
    amountReported: def.amountReported ?? null,
    organisms: def.organisms,
    suppliersNamed: def.suppliersNamed ?? [],
    feedCoverage: def.feedCoverage,
    investigationPath: def.investigationPath ?? null,
    es: def.es,
    en: def.en,
    sources: def.sources,
    related,
  }

  if (!def.query) {
    return {
      success: true,
      data: {
        ...base,
        crossRef: null,
        explorerQuery: null,
        meta: {
          crossReferenceBasis: 'this case has no cross-reference: the spending does not travel through the Compras Estatales open data',
        },
      },
    }
  }

  await requireDatabase()
  const crossRef = await runCrossReference(casoToQueryParams(def.query), { ledgerLimit: 30, withBuyers: true })
  const explorerQuery = casoExplorerQuery(def.query)

  return {
    success: true,
    data: {
      ...base,
      crossRef,
      // "Open this set in the explorer" only when the set FITS in a link. A
      // caso scoped to a whole inciso carries every buying unit under it by
      // name, which serialises to kilobytes; a truncated link would silently
      // open a DIFFERENT set of contracts than the one on this page, so the
      // link is withheld instead.
      explorerQuery: explorerQuery && explorerQueryLength(explorerQuery) <= MAX_EXPLORER_QUERY_CHARS
        ? explorerQuery
        : null,
      // What the cross-reference actually selected, in the reader's terms. The
      // per-caso `caveat` explains the limits in prose; this states the filter
      // itself, because "what the state spent with these bodies" and "what
      // these bodies bought whose object mentions X" are different claims and
      // the page must not blur them.
      scope: {
        search: def.query.search ?? null,
        buyerCount: def.query.buyers?.length ?? 0,
        suppliers: def.query.suppliers ?? [],
        yearFrom: def.query.yearFrom ?? null,
        yearTo: def.query.yearTo ?? null,
      },
      meta: {
        crossReferenceBasis: 'the DB set is what the state spent with the bodies and suppliers named in the case — a cross-reference, not a measure of wrongdoing',
        ...CROSS_REFERENCE_META,
      },
    },
  }
})
