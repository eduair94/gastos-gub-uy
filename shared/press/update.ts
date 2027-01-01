/** Cómo cambia un seguimiento en cada corrida, sin base ni red. */
import type { IParlSession } from '../models/parl_session'
import type { IPressItem } from '../models/press_item'
import type { Tracking, TrackingEvent } from '../types/tracking'
import { mergeEvents, noteEvent, noteMatches, statusFor, voteEvent, voteKey, voteMatches } from './match'
import { stillOpen } from './verify-tracking'

export type FoundNote = Pick<IPressItem, 'outletId' | 'sourceType' | 'title' | 'url' | 'section' | 'publishedAt' | 'firstSeenAt'>
export type FoundSession = Pick<IParlSession, 'videoId' | 'chamber' | 'sessionDate' | 'votes'>

/** Lo escribió una persona. Una norma que sumó el código trae `sourceType`. */
const isWritten = ({ kind, sourceType }: TrackingEvent) => kind === 'nota-editorial' || (kind === 'norma' && !sourceType)

/**
 * El curado del repo sobre lo que ya hay en la base. Los textos los manda el repo, así que una
 * corrección se publica con el deploy. De la base quedan los hechos que sumó el código.
 */
export function withStored(seed: Tracking, stored: Tracking | undefined): Tracking {
  if (!stored) return seed
  const found = stored.events.filter(e => !isWritten(e))
  const events = mergeEvents(seed.events, found)
  return {
    ...seed,
    // Una persona pudo retirarlo: el deploy no lo vuelve a publicar.
    status: stored.status,
    rejectedReasons: stored.rejectedReasons,
    events,
    checkedAt: stored.checkedAt,
    openedAt: stored.openedAt,
    lastEventAt: events[0]?.date ?? stored.lastEventAt,
  }
}

/** El archivo guarda una nota minutos después de verla. Se vuelve a mirar la última hora para no saltear ninguna. */
export const OVERLAP_MS = 60 * 60 * 1000

/** Suma las notas y las votaciones que hablan del tema, y lo cierra o lo reabre según la fecha. */
export function advance(tracking: Tracking, notes: FoundNote[], sessions: FoundSession[], now: Date): Tracking {
  const incoming = [
    ...notes
      .filter(n => n.publishedAt >= tracking.since && (!tracking.checkedAt || n.firstSeenAt.getTime() >= tracking.checkedAt.getTime() - OVERLAP_MS))
      .filter(n => noteMatches(n, tracking.matchTerms))
      .map(noteEvent),
    ...sessions
      .filter(s => s.sessionDate >= tracking.since)
      // Un trámite de la sala no es una votación del tema: el ingreso de un proyecto no lo aprueba.
      .flatMap(s => s.votes.filter(v => v.scope !== 'tramite' && voteMatches(v.subject, tracking)).map(v => voteEvent(s, v))),
  ]
  // La sesión se puede resumir de nuevo. Sus votaciones se arman otra vez, así una corregida no queda vieja.
  const reread = new Set(sessions.flatMap(s => s.votes.map(v => voteKey(s.videoId, v))))
  const events = mergeEvents(tracking.events.filter(e => !reread.has(e.key)), incoming)
  const lastEventAt = events[0]?.date ?? tracking.lastEventAt
  // Un hecho oficial nuevo puede contestar una pregunta. Las de un tema curado las escribe su archivo.
  const official = [tracking.summary.es, ...events.filter(e => e.kind === 'presidencia' || e.kind === 'norma').map(e => e.text)].join(' ')
  const unknowns = tracking.origin === 'automatico' ? stillOpen(tracking.unknowns, official) : tracking.unknowns
  return { ...tracking, events, unknowns, lastEventAt, status: statusFor(tracking.status, lastEventAt, now), checkedAt: now }
}
