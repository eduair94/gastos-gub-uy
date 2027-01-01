import type { NewsSourceType } from '../news-source-type'

/** Un texto en los dos idiomas del sitio. */
export interface Bilingual { es: string, en: string }

/**
 * De dónde sale un hecho de la cronología.
 *
 *   prensa, presidencia   titular textual del archivo de prensa
 *   votacion              recuento de `parl_sessions`: lo escuchó una máquina
 *   norma                 texto de la ley o el decreto
 *   pedido-informes       ficha del pedido en Diputados
 *   nota-editorial        lo escribió una persona. Sólo en los seguimientos curados
 */
export type TrackingEventKind = 'prensa' | 'presidencia' | 'votacion' | 'norma' | 'pedido-informes' | 'nota-editorial'

export interface TrackingSource { name: string, url: string }

export interface TrackingEvent {
  /** Identifica el hecho. La unión de cronologías no repite una clave. */
  key: string
  date: Date
  kind: TrackingEventKind
  /** El titular o el texto oficial, tal como se publicó. O la frase de una persona. */
  text: string
  /** Sólo los textos propios se traducen. Un titular queda en su idioma. */
  textEn: string | null
  sources: TrackingSource[]
  /** El medio, cuando el hecho sale del archivo de prensa. */
  outletId: string | null
  sourceType: NewsSourceType | null
}

/** Una cita literal de la norma, con lo que hay que saber para leerla. */
export interface TrackingQuote { cite: string, text: string, note: Bilingual | null, source: TrackingSource }

/** Una palabra del tema. `rare` = aparece poco en el archivo: sola casi alcanza para reconocerlo. */
export interface MatchTerm { term: string, rare: boolean }

export type TrackingStatus = 'propuesto' | 'publicado' | 'cerrado' | 'retirado'

export interface Tracking {
  slug: string
  origin: 'curado' | 'automatico'
  status: TrackingStatus
  title: Bilingual
  /** La pregunta que contesta la página. */
  question: Bilingual
  /** La respuesta corta. */
  summary: Bilingual
  quotes: TrackingQuote[]
  events: TrackingEvent[]
  unknowns: Bilingual[]
  corrections: { date: Date, text: Bilingual }[]
  matchTerms: MatchTerm[]
  /** El número de la norma, cuando ya lo tiene: ata una votación sin mirar las palabras. */
  lawNumber: string | null
  /** Desde cuándo se buscan notas. */
  since: Date
  /** Hasta qué momento del archivo ya se buscó. */
  checkedAt: Date | null
  openedAt: Date
  lastEventAt: Date
  /** El hecho oficial del que nació un tema automático. Un tema retirado no se reabre por el mismo hecho. */
  officialKey: string | null
  /** Por qué el verificador lo frenó, o por qué una persona lo retiró. */
  rejectedReasons: string[]
  model: string | null
  /** La respuesta del modelo, tal como llegó. Se guarda antes de leerla: ya está paga. */
  answer: string | null
}
