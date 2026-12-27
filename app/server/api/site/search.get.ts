import { createError, defineEventHandler, getQuery } from 'h3'
import { DailyInvestigationModel } from '../../../../shared/models/daily_investigation'
import { PUBLISHED_NOTES } from '../../../../shared/daily/withdrawn'
import { listAllCasoDefs } from '../../utils/casos'
import { listCurroDefs } from '../../utils/curros'
import { connectToDatabase, mongoose } from '../../utils/database'
import { sanitizeSearch, toInt } from '../../utils/query'
import { listRecopDefs } from '../../utils/recopilatorios'
import { SITE_PAGES } from '../../utils/site-pages'
import { buildSiteIndex, searchSite, type SiteDocument, type SiteIndex } from '../../utils/site-search'

/**
 * Busca en todo lo que el sitio tiene escrito: páginas, fichas de caso, curros, recopilatorios, notas
 * diarias y sesiones del Parlamento.
 *
 * `/api/search` busca en los datos: contratos, empresas y organismos. Son dos preguntas distintas.
 *
 * El índice entra en memoria: unos 1.500 documentos de título y resumen. Se rearma cada diez minutos.
 */
const INDEX_TTL_MS = 10 * 60_000

async function readDocuments(): Promise<SiteDocument[]> {
  await connectToDatabase()
  const [cases, notes, sessions] = await Promise.all([
    listAllCasoDefs(),
    DailyInvestigationModel.find(PUBLISHED_NOTES).select('slug es.title es.dek subjectLabel').maxTimeMS(8000).lean(),
    mongoose.connection.db!.collection('parl_sessions')
      .find({ summarizedAt: { $ne: null } }, { projection: { '_id': 0, 'videoId': 1, 'headline': 1, 'summary': 1, 'videoTitle': 1, 'topics.title': 1 }, maxTimeMS: 8000 })
      .toArray(),
  ])
  return [
    ...SITE_PAGES.map(page => ({ kind: 'page' as const, path: page.path, title: page.title, summary: page.description, extra: page.headings.join(' ') })),
    ...cases.map(c => ({ kind: 'cases' as const, id: c.slug, path: `/investigaciones/casos/${c.slug}`, title: c.es.title, summary: c.es.dek, extra: [...c.organisms, ...(c.suppliersNamed ?? [])].join(' ') })),
    ...listCurroDefs().map(c => ({ kind: 'curros' as const, id: c.slug, path: `/curros/${c.slug}`, title: c.es.title, summary: c.es.dek })),
    ...listRecopDefs().map(c => ({ kind: 'compilations' as const, id: c.slug, path: `/recopilatorios/${c.slug}`, title: c.es.title, summary: c.es.dek })),
    ...notes.map(n => ({ kind: 'daily_notes' as const, id: n.slug, path: `/investigaciones/diario/${n.slug}`, title: n.es?.title ?? '', summary: n.es?.dek ?? '', extra: n.subjectLabel })),
    ...sessions.map(s => ({
      kind: 'parliament' as const,
      id: String(s.videoId),
      path: `/parlamento/${s.videoId}`,
      title: String(s.headline ?? s.videoTitle ?? ''),
      summary: String(s.summary ?? ''),
      extra: `${s.videoTitle ?? ''} ${((s.topics ?? []) as { title?: string }[]).map(topic => topic.title).join(' ')}`,
    })),
  ]
}

let cached: { index: SiteIndex, at: number } | undefined
let building: Promise<SiteIndex> | undefined

/** Un índice viejo sirve mientras se arma el nuevo, y también si la base no contesta. */
function siteIndex(): Promise<SiteIndex> {
  if (cached && Date.now() - cached.at < INDEX_TTL_MS) return Promise.resolve(cached.index)
  building ??= readDocuments()
    .then((documents) => {
      cached = { index: buildSiteIndex(documents), at: Date.now() }
      return cached.index
    })
    .finally(() => { building = undefined })
  if (!cached) return building
  building.catch((error: Error) => console.warn('[site-search] no se pudo rearmar el índice:', error.message))
  return Promise.resolve(cached.index)
}

export default defineEventHandler(async (event) => {
  const query = getQuery(event)
  const q = sanitizeSearch(query.q)
  if (!q) throw createError({ statusCode: 400, statusMessage: 'Falta la búsqueda: ?q=' })
  const limit = toInt(query.limit, 10, 1, 50)

  let index: SiteIndex
  try {
    index = await siteIndex()
  }
  catch (error) {
    throw createError({ statusCode: 503, statusMessage: 'No pudimos leer el índice del sitio', cause: error })
  }
  const { items, total } = searchSite(index, q, limit)
  return {
    success: true,
    data: { items: items.map(({ kind, id, path, title, summary }) => ({ kind, id, path, title, summary })), total },
  }
})
