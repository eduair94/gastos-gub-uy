/**
 * Lee los hechos oficiales de los que puede nacer un seguimiento. Es puro: recibe la página y devuelve hechos.
 *
 * Las resoluciones de Presidencia quedan afuera a propósito: nombran a quien pidió información pública.
 */
import type { TrackingEvent, TrackingEventKind } from '../types/tracking'
import { decodeFeedText } from '../utils/feed-text'

export type OfficialKind = Extract<TrackingEventKind, 'presidencia' | 'norma' | 'pedido-informes'>

export interface OfficialFact {
  /** La dirección del documento. Identifica el hecho entre corridas. */
  key: string
  kind: OfficialKind
  date: Date
  title: string
  /** Lo que la lista dice además del título. */
  summary: string
  sourceName: string
  lawNumber: string | null
}

/** El mediodía de Montevideo: ninguna de estas listas dice la hora. */
const noon = (year: string, month: string, day: string) => new Date(Date.UTC(Number(year), Number(month) - 1, Number(day), 15))

const NORM = /<span class="Box-info">\s*(\d{2})\/(\d{2})\/(\d{4})\s*<\/span>[\s\S]*?<h3>\s*<a href="(https:\/\/medios\.presidencia\.gub\.uy\/[^"]+)"[^>]*>([\s\S]*?)<\/a>\s*<\/h3>([\s\S]*?)(?=<\/li>)/g

/** La lista de leyes o de decretos de Presidencia. */
export function parseNorms(html: string): OfficialFact[] {
  return [...html.matchAll(NORM)].map(([, day, month, year, url, heading, rest]) => {
    // «Ley N° 20.584 de fecha 24/12/2026 Ley de Competitividad»: la fecha ya está en su campo.
    const title = decodeFeedText(heading!).replace(/\s+de fecha \d{2}\/\d{2}\/\d{4}\s*/, '. ')
    return {
      key: url!,
      kind: 'norma' as const,
      date: noon(year!, month!, day!),
      title,
      summary: decodeFeedText(rest!),
      sourceName: 'Presidencia · normativa',
      lawNumber: /^Ley N° ([\d.]+)/.exec(title)?.[1]?.replace(/\./g, '') ?? null,
    }
  })
}

interface RequestRow { Organismo?: string | null, Fecha?: string | null, Autores?: string | null, Tema?: string | null, URLoficio?: string | null }

/** Los pedidos de informes que Diputados publica como datos abiertos. La lista trae todo el período. */
export function parseInfoRequests(rows: RequestRow[], since: Date): OfficialFact[] {
  return rows.flatMap((row) => {
    const day = /^(\d{4})\/(\d{2})\/(\d{2})$/.exec(row.Fecha ?? '')
    if (!day || !row.URLoficio || !row.Tema || !row.Organismo || !row.Autores) return []
    const date = noon(day[1]!, day[2]!, day[3]!)
    if (date < since) return []
    return [{
      key: row.URLoficio,
      kind: 'pedido-informes' as const,
      date,
      title: row.Tema.trim(),
      summary: `Pedido de informes de ${row.Autores.trim()} a ${row.Organismo.trim()}`,
      sourceName: 'Cámara de Representantes · pedidos de informes',
      lawNumber: null,
    }]
  })
}

/** El cuerpo de una noticia de Presidencia, sin menús ni botones. Vacío si la página cambió de forma. */
export function presidenciaArticleText(html: string): string {
  const start = html.indexOf('<p class="Page-description">')
  const end = html.indexOf('</article>', start)
  return start < 0 || end < 0 ? '' : decodeFeedText(html.slice(start, end).replace(/<\/(?:p|li|h\d)>/g, '. ')).replace(/\s*([.:;])(?:\s*\.)+/g, '$1')
}

export function officialEvent(fact: OfficialFact): TrackingEvent {
  return {
    key: fact.key,
    date: fact.date,
    kind: fact.kind,
    text: fact.kind === 'pedido-informes' ? `${fact.summary}: «${fact.title}»` : fact.title,
    textEn: null,
    sources: [{ name: fact.sourceName, url: fact.key }],
    outletId: fact.kind === 'presidencia' ? 'presidencia' : null,
    sourceType: 'oficial',
  }
}
