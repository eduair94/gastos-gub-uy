import { PUBLISHED_NOTES, withoutWithdrawnNotes } from '../../../../shared/daily/withdrawn'
import { DailyInvestigationModel } from '../../../../shared/models/daily_investigation'
import { NewsletterDailyIssueModel } from '../../../../shared/models/newsletter_daily_issue'
import { InfoRequestModel, type IInfoRequest } from '../../../../shared/models/info_request'
import { publicNote } from '../../utils/info-request-public'
import { connectToDatabase } from '../../utils/database'

/**
 * Las notas diarias, las ediciones diarias del newsletter y las notas de pedidos sin respuesta.
 *
 * TTL CORTO A PROPÓSITO. Los otros sitemaps cachean seis horas porque su contenido cambia por
 * lotes. Acá se publica una nota nueva todas las mañanas, y seis horas de caché serían seis
 * horas en las que el crawler no ve lo del día. Una hora alcanza y el costo es una consulta.
 *
 * SÓLO LO PUBLICADO. Una nota rechazada por el verificador sigue en la colección con sus
 * motivos y no puede entrar acá: meter en el sitemap una URL que contesta 404 es exactamente el
 * defecto que ya se arregló en las fichas.
 */
const TTL_MS = 60 * 60 * 1000
let cache: { urls: unknown[], at: number } | null = null

export default defineSitemapEventHandler(async () => {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.urls
  await connectToDatabase()

  const [notes, issues, requests] = await Promise.all([
    DailyInvestigationModel.find(PUBLISHED_NOTES)
      .select('slug updatedAt')
      .sort({ publishedAt: -1 })
      .lean(),
    NewsletterDailyIssueModel.find({ status: 'published' })
      .select('slug updatedAt dayKey title excerpt notes.slug notes.lane')
      .sort({ publishedAt: -1 })
      .lean(),
    InfoRequestModel.find({ noteAt: { $ne: null } }).lean<IInfoRequest[]>(),
  ])

  const urls = [
    ...notes.map(note => ({
      loc: `/investigaciones/diario/${note.slug}`,
      lastmod: note.updatedAt,
      changefreq: 'never' as const,
      priority: 0.6,
    })),
    // Una edición sin notas vigentes es una página sin contenido propio: sale también con `noindex`.
    ...issues.filter(issue => withoutWithdrawnNotes(issue).notes.length).map(issue => ({
      loc: `/blog/${issue.slug}`,
      lastmod: issue.updatedAt,
      changefreq: 'never' as const,
      priority: 0.5,
    })),
    ...requests.flatMap(row => publicNote(row) ?? []).map(note => ({
      loc: note.path,
      lastmod: note.noteAt,
      changefreq: 'weekly' as const,
      priority: 0.6,
    })),
  ]
  cache = { urls, at: Date.now() }
  return urls
})
