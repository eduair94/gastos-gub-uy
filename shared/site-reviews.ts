/**
 * Lo que la gente opina de este sitio en Trustpilot. Puro: sin red y sin base.
 *
 * El servidor lee la página del dominio y el lector no le pide nada a Trustpilot.
 */
export interface SiteReview {
  id: string
  author: string
  rating: number
  text: string
  publishedAt: string
  language: string
}

export interface SiteReviews {
  /** Puntaje de 1 a 5. Es `null` mientras nadie opinó. */
  score: number | null
  /** Todas las que cuenta Trustpilot, y no sólo las que se muestran. */
  total: number
  /** Las últimas, buenas y malas por igual. */
  latest: SiteReview[]
}

const SHOWN = 9

export function trustpilotLinks(siteUrl: string) {
  const { host } = new URL(siteUrl)
  return {
    page: `https://www.trustpilot.com/review/${host}`,
    write: `https://www.trustpilot.com/evaluate/${host}`,
  }
}

type Loose = Record<string, unknown>
const object = (value: unknown): Loose => (value && typeof value === 'object' ? value as Loose : {})
const words = (value: unknown): string => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '')
const number = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0)

/** Trustpilot arma el título que falta con las primeras palabras del texto, cortadas con «…». */
function wholeText(title: string, text: string): string {
  if (!title || text.startsWith(title.replace(/…$/, '').trimEnd())) return text
  return text ? `${title}${/[.!?…]$/.test(title) ? '' : '.'} ${text}` : title
}

function readReview(raw: unknown): SiteReview[] {
  const { id, rating, title, text, language, isPending, dates, consumer } = object(raw)
  const said = wholeText(words(title), words(text))
  const publishedAt = Date.parse(words(object(dates).publishedDate))
  const stars = number(rating)
  const isReadable = typeof id === 'string' && said && !isPending && !Number.isNaN(publishedAt)
  if (!isReadable || !Number.isInteger(stars) || stars < 1 || stars > 5) return []
  return [{
    id,
    author: words(object(consumer).displayName),
    rating: stars,
    text: said,
    publishedAt: new Date(publishedAt).toISOString(),
    language: words(language) || 'es',
  }]
}

/** Da `null` si la respuesta no es una página de Trustpilot. Una opinión ilegible queda afuera sola. */
export function parseSiteReviews(body: unknown): SiteReviews | null {
  const { businessUnit, reviews } = object(object(object(body).data).pageProps)
  if (!businessUnit || !Array.isArray(reviews)) return null
  const { numberOfReviews, trustScore } = object(businessUnit)
  const latest = reviews.flatMap(readReview).sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
  // La cuenta de Trustpilot puede ir atrás de su lista.
  const total = Math.max(number(numberOfReviews), latest.length)
  return { score: (total && number(trustScore)) || null, total, latest: latest.slice(0, SHOWN) }
}
