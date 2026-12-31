import { SupplierPatternModel } from '../../utils/models'
import { connectToDatabase } from '../../utils/database'
import { canonicalSupplierRows } from '../../../../shared/utils/combine-supplier-records'
import { supplierPath } from '../../../../shared/utils/supplier-path'

/** See buyers.ts for why this is a separate, named sitemap source. */
const TTL_MS = 6 * 60 * 60 * 1000
let cache: { urls: unknown[], at: number } | null = null

export default defineSitemapEventHandler(async () => {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.urls

  await connectToDatabase()
  const suppliers = await SupplierPatternModel.find({}).select('supplierId lastAwardAt').lean()
  // Un RUT con dos grafías tiene dos fichas y una sola URL canónica. Acá va sólo la canónica.
  const urls = canonicalSupplierRows(suppliers).map(s => ({
    // `supplierPath`, NOT `encodeURIComponent`: the slash inside a supplier id is
    // a path separator. Encoding it produced a URL the page then canonicalised
    // away, which disavowed all 43,015 rows of this sitemap. See the helper.
    loc: supplierPath(s.supplierId),
    // La última adjudicación, no `lastUpdated`: el job lo reescribe cada 6 h y toda la lista decía
    // «modificada hoy». Google ignora un `lastmod` que no dice nada.
    lastmod: s.lastAwardAt ?? undefined,
    changefreq: 'weekly' as const,
    priority: 0.6,
  }))

  cache = { urls, at: Date.now() }
  return urls
})
