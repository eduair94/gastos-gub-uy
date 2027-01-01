/**
 * Decide si un hecho oficial abre un seguimiento. Lo decide el código: ningún titular llega a un modelo.
 */
import type { MatchTerm, Tracking } from '../types/tracking'
import { countShared, distinctiveTerms, hasAll, namedIn, sharesTopic, topicTerms, voteMatches } from './match'
import type { OfficialFact } from './official'
import { outletById } from './outlets'
import { isElsewhere, isExcluded, isPolitical } from './political'
import type { FoundNote } from './update'
import { EXCLUDED_REASON } from './verify-tracking'

export const MIN_GROUPS = 3
/** Un temporal o un feriado también tiene hecho oficial y tres medios. Sin política de por medio no es un seguimiento. */
const MIN_POLITICAL_GROUPS = 2
/** Con cuántas palabras del hecho se buscan notas. */
const MAX_TERMS = 8
const REJECTED_MS = 30 * 24 * 60 * 60 * 1000
export const MAX_OPENINGS_PER_DAY = 2
export const MAX_CALLS_PER_DAY = 6

/** En qué parte de las notas del archivo aparece cada palabra, de 0 a 1. */
export function termFrequency(notes: { terms: string[] }[]): (term: string) => number {
  const count = new Map<string, number>()
  for (const note of notes) for (const term of new Set(note.terms)) count.set(term, (count.get(term) ?? 0) + 1)
  return term => (count.get(term) ?? 0) / Math.max(notes.length, 1)
}

const groupOf = (note: FoundNote) => outletById(note.outletId)?.group ?? note.outletId
const countGroups = (notes: FoundNote[]) => new Set(notes.map(groupOf)).size

/** Las palabras del tema. En un pedido de informes, el resumen nombra al autor y al ministerio: no es el tema. */
const topicOf = ({ kind, title, summary }: Pick<OfficialFact, 'kind' | 'title' | 'summary'>) => (kind === 'pedido-informes' ? title : `${title} ${summary}`)

export interface Coverage { matchTerms: MatchTerm[], notes: FoundNote[] }

/**
 * Las notas de prensa que hablan del hecho, o null si no lo cubrieron tres dueños distintos.
 *
 * Todas tienen que compartir el MISMO par de palabras. Tres notas con tres pares distintos son tres
 * temas que se parecen en algo.
 *
 * Un nombre propio nunca es una palabra del tema. Si lo fuera, entraría toda nota sobre esa persona o ese lugar.
 */
export function coverage(
  fact: Pick<OfficialFact, 'kind' | 'title' | 'summary'>, notes: FoundNote[], frequency: (term: string) => number, isName: (term: string) => boolean,
): Coverage | null {
  // Un pedido de informes es lo que sospecha un legislador. Se suma a un tema abierto y no abre uno.
  if (fact.kind === 'pedido-informes' || isExcluded({ title: `${fact.title} ${fact.summary}`, section: null })) return null
  const candidates = distinctiveTerms(topicOf(fact), frequency, Infinity).filter(t => !isName(t.term)).slice(0, MAX_TERMS)
  const press = notes.filter(n => n.sourceType === 'prensa' && !isElsewhere(n))
  const sensitive = press.filter(isExcluded)

  let best: Coverage | null = null
  for (const [i, a] of candidates.entries()) {
    for (const b of candidates.slice(i + 1)) {
      if (!a.rare && !b.rare) continue
      const found = press.filter(n => hasAll(n.title, [a, b]))
      if (countGroups(found) < MIN_GROUPS || countGroups(found.filter(isPolitical)) < MIN_POLITICAL_GROUPS) continue
      if (best && countGroups(found) <= countGroups(best.notes)) continue
      // Una tercera palabra entra sólo si dos dueños la usaron: si no, trae notas de otro tema.
      // El título de una norma lleva mayúsculas en todas las palabras: ahí no dicen nada.
      const named = namedIn([...found.map(n => n.title), ...(fact.kind === 'presidencia' ? [fact.title] : [])])
      if (named(a.term) || named(b.term)) continue
      const extra = candidates.filter(t => t !== a && t !== b && !named(t.term) && countGroups(found.filter(n => hasAll(n.title, [t]))) >= 2)
      const matchTerms = [a, b, ...extra]
      // Si un medio cuenta algo con esas palabras como una causa penal o una muerte, el tema puede serlo.
      if (sensitive.some(n => matchTerms.some(t => t.rare && hasAll(n.title, [t])) || hasAll(n.title, [a, b]))) continue
      best = { matchTerms, notes: found }
    }
  }
  return best
}

/**
 * El tema de un hecho que ya tiene seguimiento. Uno retirado también cuenta: no se abre otra vez con otro hecho.
 *
 * Reconocer un tema pide MENOS que sumarle un hecho: dos palabras con una rara, o una nota en común.
 * Contra uno retirado alcanza una palabra de su título o del tema, o dos de sus hechos. El que se rechazó por
 * un tema excluido cuenta igual durante un mes: otro documento del mismo asunto puede no nombrarlo. Equivocarse acá deja un tema sin abrir. Equivocarse al revés publica de nuevo lo que una persona retiró.
 */
export function trackingFor(fact: OfficialFact, trackings: Tracking[], notes: FoundNote[], frequency: (term: string) => number): Tracking | undefined {
  const urls = new Set([fact.key, ...notes.map(n => n.url)])
  const words = topicOf(fact)
  const own = topicTerms(words, frequency)
  const rejected = (t: Tracking) => t.status === 'propuesto' && t.rejectedReasons.includes(EXCLUDED_REASON) && Math.abs(fact.date.getTime() - t.openedAt.getTime()) < REJECTED_MS
  return trackings.find(t => t.officialKey === fact.key)
    ?? trackings.find(t => (t.status !== 'propuesto' || rejected(t)) && (
      t.events.some(e => urls.has(e.key) || e.sources.some(s => urls.has(s.url)))
      || voteMatches(words, t) || sharesTopic(words, t.matchTerms)
      || ((t.status === 'retirado' || rejected(t)) && (
        countShared(`${t.title.es} ${t.question.es} ${t.matchTerms.map(m => m.term).join(' ')}`, own) >= 1
        || countShared(t.events.map(e => e.text).join(' '), own.filter(m => m.rare)) >= 2
      ))
    ))
}

/** El hecho entra en la cronología de un tema con la misma regla que una votación. Un tema de dos palabras pide las dos. */
export function aboutTopic(fact: OfficialFact, topic: Pick<Tracking, 'lawNumber' | 'matchTerms'>): boolean {
  const words = topicOf(fact)
  if (isExcluded({ title: words, section: null })) return false
  return voteMatches(words, topic) || (topic.matchTerms.length === 2 && sharesTopic(words, topic.matchTerms))
}

export const slugOf = (title: string): string =>
  title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '')
