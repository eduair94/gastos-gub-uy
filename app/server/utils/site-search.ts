import { tokenize } from '../../../shared/utils/text'

/** Algo que el sitio tiene escrito: una página, una ficha, una nota o una sesión. */
export interface SiteDocument {
  kind: 'page' | 'cases' | 'curros' | 'compilations' | 'daily_notes' | 'parliament'
  path: string
  title: string
  summary: string
  /** Lo que se busca además del título y del resumen: subtítulos, temas, organismos. */
  extra?: string | undefined
  /** El `slug` o el `videoId`, para pedir el texto entero. */
  id?: string | undefined
}

/** Palabras que están en todos lados. Buscar «gasto en el sunca» no puede traer todo lo que dice «en». */
const STOPWORDS = new Set('a al como con cual cuanto cuantos de del donde el en es esta este la las lo los mas o para por que quien se sin sobre son su sus un una uno y ya the of in and for what is how'.split(' '))

interface Indexed { document: SiteDocument, title: string[], summary: string[], extra: string[] }

export type SiteIndex = Indexed[]

export function buildSiteIndex(documents: SiteDocument[]): SiteIndex {
  return documents.map(document => ({
    document,
    title: tokenize(document.title),
    summary: tokenize(document.summary),
    extra: tokenize(`${document.extra ?? ''} ${document.path}`),
  }))
}

/** 2 si la palabra está igual, 1 si empieza igual («licitacion» y «licitaciones»), 0 si no está. */
function hit(words: string[], wanted: string): number {
  if (words.includes(wanted)) return 2
  const stem = wanted.length > 5 ? wanted.slice(0, -2) : wanted
  return stem.length >= 4 && words.some(word => word.startsWith(stem)) ? 1 : 0
}

/** Los documentos que tienen más palabras de la búsqueda. El título pesa más que el resumen. */
export function searchSite(index: SiteIndex, query: string, limit: number): { items: SiteDocument[], total: number } {
  const all = [...new Set(tokenize(query))]
  const useful = all.filter(word => !STOPWORDS.has(word))
  const words = (useful.length ? useful : all).slice(0, 12)
  if (!words.length) return { items: [], total: 0 }

  const found = index.flatMap((entry) => {
    let matched = 0
    let score = 0
    for (const word of words) {
      const points = 5 * hit(entry.title, word) + 2 * hit(entry.summary, word) + hit(entry.extra, word)
      if (points) matched++
      score += points
    }
    if (!matched) return []
    // Tener todas las palabras vale más que repetir una.
    const coverage = matched / words.length
    return [{ document: entry.document, score: score * coverage * coverage + (entry.document.kind === 'page' ? 1 : 0), matched }]
  })
  const best = Math.max(0, ...found.map(item => item.matched))
  // Con tres palabras, un documento que sólo tiene una es ruido.
  const kept = found.filter(item => item.matched >= Math.min(best, Math.ceil(words.length / 2))).sort((a, b) => b.score - a.score)
  return { items: kept.slice(0, limit).map(item => item.document), total: kept.length }
}
