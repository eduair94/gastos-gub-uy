/**
 * Lee el feed de un medio. Es puro: recibe el texto y devuelve titulares.
 *
 * De cada nota sale medio, título, fecha, sección y enlace. Dos feeds traen el artículo entero en el
 * XML: acá se ignora, y no se guarda en ningún lado.
 */
import { decodeFeedText } from '../utils/feed-text'
import type { Outlet } from './outlets'

export interface PressNote {
  url: string
  title: string
  section: string | null
  publishedAt: Date
}

/** Un feed fija notas viejas al final. La de 2017 de la diaria no es una novedad. */
const MAX_AGE_MS = 45 * 24 * 60 * 60 * 1000
const CLOCK_SKEW_MS = 60 * 60 * 1000

const TRACKING = /^(utm_\w+|fbclid|gclid|ref|source|outputType)$/i

/** La dirección sin rastreo ni ancla. El resto de la consulta queda: en Montevideo Portal es el id de la nota. */
export function canonicalUrl(raw: string): string | null {
  let url: URL
  try { url = new URL(raw.trim()) } catch { return null }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  url.protocol = 'https:'
  url.hash = ''
  for (const name of [...url.searchParams.keys()]) if (TRACKING.test(name)) url.searchParams.delete(name)
  // `searchParams` reescribe `?987354` como `?987354=`: son la misma nota con dos direcciones.
  url.search = url.search.replace(/=(?=&|$)/g, '')
  return url.toString()
}

const field = (block: string, tag: string): string =>
  decodeFeedText((new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`).exec(block) ?? [])[1] ?? '')

const blocks = (body: string, tag: string): string[] =>
  [...body.matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'g'))].map(m => m[1]!)

/** La sección está en la dirección cuando el feed no la nombra: `/politica/titulo-n123`. */
function sectionFromUrl(url: string): string | null {
  const parts = new URL(url).pathname.split('/').filter(Boolean)
  return parts.length >= 2 && /^[a-z-]{3,30}$/.test(parts[0]!) ? parts[0]!.replace(/-/g, ' ') : null
}

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'setiembre', 'octubre', 'noviembre', 'diciembre']

/** «31 de Diciembre, 2026», al mediodía de Montevideo: la página no dice la hora. */
function presidenciaDate(text: string): Date | null {
  const m = /(\d{1,2}) de (\p{L}+),? (?:de )?(\d{4})/u.exec(text)
  const month = m ? MONTHS.indexOf(m[2]!.toLowerCase().replace('septiembre', 'setiembre')) : -1
  return m && month >= 0 ? new Date(Date.UTC(Number(m[3]), month, Number(m[1]), 15)) : null
}

interface RawNote { link: string, title: string, section: string | null, date: Date | null }

const readers: Record<Outlet['format'], (body: string) => RawNote[]> = {
  'rss': body => blocks(body, 'item').map(b => ({
    link: field(b, 'link'), title: field(b, 'title'), section: field(b, 'category') || null, date: new Date(field(b, 'pubDate')),
  })),
  'news-sitemap': body => blocks(body, 'url').map(b => ({
    link: field(b, 'loc'), title: field(b, 'news:title'), section: null, date: new Date(field(b, 'news:publication_date')),
  })),
  'presidencia': body => [...body.matchAll(/<article about="([^"]+)">([\s\S]*?)<\/article>/g)].map(([, about, b]) => ({
    link: `https://www.gub.uy${about}`,
    title: field(b!, 'h3'),
    section: null,
    date: presidenciaDate(decodeFeedText((/class="Box-info">([\s\S]*?)<\/div>/.exec(b!) ?? [])[1] ?? '')),
  })),
}

/** Las notas de un feed. Vacío si el cuerpo no es ese feed: quien llama lo cuenta como lectura fallida. */
export function parseFeed(body: string, outlet: Outlet, now: Date): PressNote[] {
  const notes = new Map<string, PressNote>()
  for (const raw of readers[outlet.format](body)) {
    const url = canonicalUrl(raw.link)
    if (!url || !raw.title || !raw.date || Number.isNaN(raw.date.getTime())) continue
    if (now.getTime() - raw.date.getTime() > MAX_AGE_MS) continue
    const future = raw.date.getTime() > now.getTime() + CLOCK_SKEW_MS
    const section = raw.section ?? (outlet.format === 'news-sitemap' ? sectionFromUrl(url) : null)
    notes.set(url, { url, title: raw.title, section, publishedAt: future ? now : raw.date })
  }
  return [...notes.values()]
}
