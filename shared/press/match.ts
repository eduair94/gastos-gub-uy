/** Qué nota y qué votación entran en la cronología de un tema. Lo decide el código, nunca un modelo. */
import type { IParlVote } from '../models/parl_session'
import type { IPressItem } from '../models/press_item'
import type { MatchTerm, Tracking, TrackingEvent } from '../types/tracking'
import { outletById } from './outlets'
import { isElsewhere, isExcluded } from './political'
import { terms } from './text'

/** Una palabra es rara cuando aparece en menos de una de cada cien notas. */
const RARE_SHARE = 0.01

/** La misma regla que la búsqueda: una palabra larga vale por su comienzo. */
const sameWord = (word: string, term: string) => (term.length >= 5 ? word.startsWith(term) : word === term)

/** Nombran el trámite, no el tema. «Pedido» e «informes» juntan tres pedidos que no tienen nada que ver. */
const PROCEDURAL = /^(?:pedidos?|informes?|leyes|decret\w+|resolucion\w*|reglament\w+|norma\w*|articulos?|regimen|aprueb\w+|aprob\w+|establec\w+|modific\w+|sustituy\w+|derog\w+|dispon\w+|autoriza\w*|creacion|ministr\w+|ministerios?|nacional\w*|republica|direccion|administracion|proyectos?|situacion|periodo|realizad[ao]s?|comprendid[ao]s?)$/

/**
 * Las palabras que distinguen un texto oficial, de la menos frecuente a la más frecuente.
 * `frequency` dice en qué parte de las notas aparece cada una, de 0 a 1.
 */
export function distinctiveTerms(text: string, frequency: (term: string) => number, max = 8): MatchTerm[] {
  return terms(text)
    .map(term => ({ term, share: frequency(term) }))
    // Un número suelto une temas que no tienen nada que ver. Una palabra que ningún titular usa no junta notas.
    .filter(({ term, share }) => term.length >= 4 && !/^\d+$/.test(term) && !PROCEDURAL.test(term) && share > 0)
    .sort((a, b) => a.share - b.share || b.term.length - a.term.length)
    .slice(0, max)
    .map(({ term, share }) => ({ term, rare: share < RARE_SHARE }))
}

const shared = (words: string[], matchTerms: MatchTerm[]) => matchTerms.filter(({ term }) => words.some(w => sameWord(w, term)))

/** El titular tiene todas esas palabras. */
export const hasAll = (title: string, matchTerms: MatchTerm[]): boolean => shared(terms(title), matchTerms).length === matchTerms.length

/** Dos palabras del tema, una de ellas rara. */
export function sharesTopic(text: string, matchTerms: MatchTerm[]): boolean {
  const found = shared(terms(text), matchTerms)
  return found.length >= 2 && found.some(t => t.rare)
}

/** Una nota que habla del tema. Fuera quedan los temas excluidos y lo que pasa en otro país. */
export const noteMatches = (note: { title: string, section: string | null }, matchTerms: MatchTerm[]): boolean =>
  !isExcluded(note) && !isElsewhere(note) && sharesTopic(note.title, matchTerms)

/** Una votación se ata por el número de la norma o por tres palabras. Nunca por la fecha. */
export function voteMatches(subject: string, { lawNumber, matchTerms }: Pick<Tracking, 'lawNumber' | 'matchTerms'>): boolean {
  const digits = subject.replace(/(\d)\.(\d{3})\b/g, '$1$2')
  if (lawNumber && new RegExp(`\\b${lawNumber}\\b`).test(digits)) return true
  const found = shared(terms(subject), matchTerms)
  return found.length >= 3 && found.some(t => t.rare)
}

export function noteEvent(note: Pick<IPressItem, 'outletId' | 'sourceType' | 'title' | 'url' | 'publishedAt'>): TrackingEvent {
  return {
    key: note.url,
    date: note.publishedAt,
    kind: note.sourceType === 'oficial' ? 'presidencia' : 'prensa',
    text: note.title,
    textEn: null,
    sources: [{ name: outletById(note.outletId)?.name ?? note.outletId, url: note.url }],
    outletId: note.outletId,
    sourceType: note.sourceType,
  }
}

const CHAMBER: Record<string, Record<'es' | 'en', string>> = {
  senadores: { es: 'Cámara de Senadores', en: 'Senate' },
  representantes: { es: 'Cámara de Representantes', en: 'House of Representatives' },
  asamblea: { es: 'Asamblea General', en: 'General Assembly' },
}

export function voteEvent(session: { videoId: string, chamber: string, sessionDate: Date }, vote: Pick<IParlVote, 't' | 'inFavor' | 'present' | 'subject'>): TrackingEvent {
  const chamber = CHAMBER[session.chamber] ?? { es: session.chamber, en: session.chamber }
  return {
    key: `voto:${session.videoId}:${vote.t}`,
    date: session.sessionDate,
    kind: 'votacion',
    text: `${chamber.es}: ${vote.inFavor} votos en ${vote.present}. ${vote.subject}`,
    textEn: `${chamber.en}: ${vote.inFavor} votes out of ${vote.present}. ${vote.subject}`,
    sources: [{ name: 'YouTube', url: `https://www.youtube.com/watch?v=${session.videoId}&t=${Math.floor(vote.t)}s` }],
    outletId: null,
    sourceType: null,
  }
}

/** Une dos cronologías, de la más nueva a la más vieja. Un hecho ya publicado no cambia de texto. */
export function mergeEvents(current: TrackingEvent[], incoming: TrackingEvent[]): TrackingEvent[] {
  const seen = new Set<string>()
  // Una nota que ya respalda un hecho escrito por una persona no se repite como titular.
  const cited = new Set(current.filter(e => e.kind === 'nota-editorial' || e.kind === 'norma').flatMap(e => e.sources.map(s => s.url)))
  return [...current, ...incoming.filter(e => !cited.has(e.key))]
    .filter(e => !seen.has(e.key) && seen.add(e.key))
    .sort((a, b) => b.date.getTime() - a.date.getTime())
}

/** Dos meses sin hechos cierran un tema. Una nota nueva lo reabre. */
export const QUIET_MS = 60 * 24 * 60 * 60 * 1000

export function statusFor(status: Tracking['status'], lastEventAt: Date, now: Date): Tracking['status'] {
  if (status !== 'publicado' && status !== 'cerrado') return status
  return now.getTime() - lastEventAt.getTime() > QUIET_MS ? 'cerrado' : 'publicado'
}
