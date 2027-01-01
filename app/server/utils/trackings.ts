import { NO_AI_OUTLETS } from '../../../shared/press/outlets'
import type { Tracking } from '../../../shared/types/tracking'

/** Un tema `propuesto` o `retirado` no existe para el público. */
export const PUBLIC_TRACKING = { status: { $in: ['publicado', 'cerrado'] } }

/** Lo que el sitio usa para trabajar y no le sirve a quien lee. */
export const TRACKING_PROJECTION = { _id: 0, __v: 0, matchTerms: 0, lawNumber: 0, since: 0, checkedAt: 0, officialKey: 0, rejectedReasons: 0, model: 0, answer: 0 }

export type PublicTracking = Omit<Tracking, 'matchTerms' | 'lawNumber' | 'since' | 'checkedAt' | 'officialKey' | 'rejectedReasons' | 'model' | 'answer'>

/** El tema sin los titulares de los medios que piden que la IA no use su contenido. */
export const forAi = (tracking: PublicTracking): PublicTracking =>
  ({ ...tracking, events: tracking.events.filter(e => !e.outletId || !NO_AI_OUTLETS.includes(e.outletId)) })

/** Cuántos medios citan los hechos del tema. Presidencia y los videos del Parlamento no son medios. */
export function outletCount(events: Tracking['events']): number {
  const press = events.filter(e => e.kind === 'prensa' || e.kind === 'nota-editorial')
  return new Set(press.flatMap(e => e.sources.map(s => s.name)).filter(name => name !== 'Presidencia')).size
}

export function trackingRow({ slug, origin, status, title, question, summary, openedAt, lastEventAt, events }: PublicTracking) {
  return { slug, origin, status, title, question, summary, openedAt, lastEventAt, lastEvent: events[0] ?? null, eventCount: events.length, outletCount: outletCount(events) }
}
