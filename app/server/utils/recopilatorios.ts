/**
 * Recopilatorios: el gasto de un evento, armado desde los renglones que lo nombran.
 *
 * Un organismo contrata varios eventos en una sola compra. Hasta el 24-12-2026 cada recopilatorio
 * sumaba la compra entera: el Desfile de Llamadas daba $ 68,1 M y son $ 22,1 M, porque arrastraba las
 * gradas de la Criolla. La misma compra contaba entera en los dos.
 *
 * Para sumar un evento: definí `words` y `pattern`, y leé la lista completa de renglones que devuelve.
 * Una palabra también nombra otra cosa: «mini-samba» es un juego mecánico.
 */
import { type CrossReference, runCrossReference } from './cross-reference'

export interface RecopQuery {
  /** buyer.id values (e.g. "98-1" = Intendencia de Montevideo). */
  buyerIds: string[]
  /** Palabras que traen las compras candidatas desde el índice de texto. */
  words: string
  /** Expresión que cumple el texto de cada renglón del evento. Admite las erratas de la fuente. */
  pattern: string
}

export interface RecopText {
  title: string
  dek: string
  /** Optional caveat shown under the ledger (data quirks, scope limits). */
  note?: string
}

export interface RecopDef {
  slug: string
  emoji: string
  query: RecopQuery
  es: RecopText
  en: RecopText
}

/** Medido el 24-12-2026: Carnaval $ 17,9 M en 47 compras, Criolla $ 73,1 M en 96 y Llamadas $ 22,1 M en 30. */
export const RECOPILATORIOS: RecopDef[] = [
  {
    slug: 'carnaval-montevideo',
    emoji: '🎭',
    query: { buyerIds: ['98-1'], words: 'carnaval samba inaugural', pattern: 'carnaval|(?<!mini-)samba|desfiles? inaugural' },
    es: {
      title: 'El Carnaval de Montevideo',
      dek: 'Lo que contrató la Intendencia de Montevideo para el carnaval: tribunas, vallado, transporte y servicios de los desfiles.',
      note: 'Suma los renglones que nombran el carnaval, el desfile inaugural o el desfile de samba. El Desfile de Llamadas tiene su propio recopilatorio.',
    },
    en: {
      title: 'Montevideo Carnival',
      dek: 'What the Montevideo city government contracted for carnival: stands, fencing, transport and services for the parades.',
      note: 'Adds up the lines that name carnival, the opening parade or the samba parade. The Llamadas Parade has its own compilation.',
    },
  },
  {
    slug: 'semana-criolla',
    emoji: '🐎',
    query: { buyerIds: ['98-1'], words: 'criolla', pattern: 'criolla' },
    es: {
      title: 'La Semana Criolla del Prado',
      dek: 'La fiesta criolla de Semana de Turismo en el Prado: gradas, venta de entradas y producción, según lo que contrató la Intendencia.',
    },
    en: {
      title: 'Prado Criolla Week',
      dek: 'The gaucho festival of Tourism Week at the Prado: stands, ticketing and production, by what the city government contracted.',
    },
  },
  {
    slug: 'desfile-de-llamadas',
    emoji: '🥁',
    query: { buyerIds: ['98-1'], words: 'llamadas llamdas', pattern: 'llama?das' },
    es: {
      title: 'El Desfile de Llamadas',
      dek: 'El desfile de comparsas de candombe por Isla de Flores: tablados, vallado, baños y logística.',
    },
    en: {
      title: 'The Llamadas Parade',
      dek: 'The candombe comparsa parade down Isla de Flores: stands, fencing, toilets and logistics.',
    },
  },
]

export function listRecopDefs(): RecopDef[] {
  return RECOPILATORIOS
}

export function getRecopDef(slug: string): RecopDef | null {
  return RECOPILATORIOS.find(r => r.slug === slug) ?? null
}

/** The bilingual text for a def in one locale, English-fallback. */
export function recopText(def: RecopDef, locale: string): RecopText {
  return locale === 'en' ? def.en : def.es
}

/** El cruce del evento. La portada y la ficha usan el mismo: no pueden dar cifras distintas. */
export function recopCrossReference({ query }: RecopDef): Promise<CrossReference> {
  return runCrossReference(
    { tag: 'award', buyerIds: query.buyerIds },
    { ledgerLimit: 100, lines: { words: query.words, pattern: query.pattern } },
  )
}

/** Los años con compras, como texto: «2022–2025». */
export function recopPeriod(byYear: CrossReference['byYear']): string | null {
  const first = byYear[0]?.year
  const last = byYear.at(-1)?.year
  if (first == null) return null
  return first === last ? String(first) : `${first}–${last}`
}
