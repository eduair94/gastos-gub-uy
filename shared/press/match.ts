/** Qué nota y qué votación entran en la cronología de un tema. Lo decide el código, nunca un modelo. */
import type { IParlVote } from '../models/parl_session'
import type { IPressItem } from '../models/press_item'
import type { MatchTerm, Tracking, TrackingEvent } from '../types/tracking'
import { outletById } from './outlets'
import { isElsewhere, isExcluded } from './political'
import { foldText, terms } from './text'

/** Una palabra es rara cuando aparece en menos de una de cada cien notas. */
const RARE_SHARE = 0.01

/** «Combustibles» y «combustible» son la misma palabra. «Importadores» e «importador» también. */
const stem = (word: string) => (word.length < 5 ? word : word.replace(/s$/, '').replace(/e$/, ''))

/** La misma palabra en singular, plural o femenino. Un comienzo igual no alcanza: «salud» no es «saludó», ni «redes» es «reducción». */
function sameWord(word: string, term: string): boolean {
  const [a, b] = [stem(word), stem(term)]
  // «Importadora» es «importador». «Importa» no es «importe»: esa raíz perdió una «e».
  return word === term || a === b || (b.length >= 6 && !/es?$/.test(term) && a === `${b}a`)
}

/**
 * Dice si una palabra es el nombre de alguien o de algo, según cómo la escriben los titulares.
 *
 * Los medios escriben en minúscula lo que no es un nombre. La primera palabra no dice nada: siempre va en
 * mayúscula. Ante la duda es un nombre.
 */
export function properNames(titles: string[]): (term: string) => boolean {
  const seen = new Map<string, { lower: number, upper: number }>()
  for (const title of titles) {
    for (const [, start, word] of title.matchAll(/(^|[.:;?!«“"‘'|]\s*)?([\p{L}\p{N}]+)/gu)) {
      if (start !== undefined) continue
      const key = stem(foldText(word!))
      const count = seen.get(key) ?? { lower: 0, upper: 0 }
      count[word === word!.toLowerCase() ? 'lower' : 'upper']++
      seen.set(key, count)
    }
  }
  return (term) => {
    const { lower, upper } = seen.get(stem(term)) ?? { lower: 0, upper: 0 }
    return lower <= upper
  }
}

/** Dice si una palabra va pegada a otra con mayúscula en alguno de esos titulares: en «Charles Carrera», «carrera» es un apellido. */
export function namedIn(titles: string[]): (term: string) => boolean {
  const words = new Set<string>()
  for (const title of titles) {
    for (const [run] of title.matchAll(/\p{Lu}\p{L}*(?: \p{Lu}\p{L}*)+/gu)) for (const word of run.split(' ').slice(1)) words.add(stem(foldText(word)))
  }
  return term => words.has(stem(term))
}

/**
 * No distinguen un tema. Un trámite, un lugar, un mes o quien gobierna juntan notas que no tienen nada que
 * ver: «gobierno» y «Salto» unen un hospital, un paro y unas viviendas.
 */
const GENERIC = new RegExp(`^(?:${[
  'pedidos?', 'informes?', 'leyes', 'decret\\w+', 'resolucion\\w*', 'reglament\\w+', 'normas?', 'normativa', 'articulos?', 'regimen', 'creacion', 'republica', 'direccion', 'administracion', 'proyectos?', 'situacion', 'periodo', 'medidas?', 'acuerdos?', 'programas?', 'planes', 'trabajos?', 'temas?', 'acto', 'obras?', 'nacional\\w*', 'departament\\w+', 'general(?:es)?', 'public[oa]s?', 'millones', 'personas',
  'aprueb\\w+', 'aprob\\w+', 'establec\\w+', 'modific\\w+', 'sustituy\\w+', 'derog\\w+', 'dispon\\w+', 'autoriz\\w+', 'realiz\\w+', 'comprend\\w+', 'entreg\\w+', 'anunci\\w+', 'present\\w+', 'inaugur\\w+', 'firm(?:o|a|aron|ara)', 'resolv\\w+', 'inform\\w+', 'particip\\w+', 'recib\\w+', 'visit\\w+', 'viaj\\w+', 'destac\\w+', 'asegur\\w+', 'comenz\\w+', 'inici\\w+', 'nuev[oa]s',
  'gobiernos?', 'presiden\\w+', 'ministr\\w+', 'ministerios?', 'subsecretari\\w+', 'ejecutivo', 'poder', 'intenden\\w+', 'parlament\\w+', 'senad\\w+', 'diputad\\w+', 'yamandu', 'orsi', 'cosse', 'oposicion', 'frente', 'amplio', 'partidos?', 'colorado', 'estado', 'estatal(?:es)?',
  'cancill\\w+', 'secretari[oa]s?', 'prosecretari\\w+', 'director\\w*', 'jerarcas?', 'vicepresiden\\w+', 'ex(?:presiden|ministr|senador|diputad|intenden|director)\\w*', 'embajador\\w*', 'legislador\\w*', 'ediles?', 'edila', 'alcald\\w+', 'lider\\w*', 'dirigentes?', 'militantes?', 'titular(?:es)?', 'funcionari\\w+', 'renunci\\w+', 'design\\w+', 'asum\\w+', 'nombr\\w+', 'reunion\\w*', 'encuentros?',
  'montevideo', 'canelones', 'maldonado', 'rocha', 'treinta', 'tres', 'cerro', 'largo', 'rivera', 'artigas', 'salto', 'paysandu', 'negro', 'soriano', 'colonia', 'jose', 'flores', 'florida', 'durazno', 'lavalleja', 'tacuarembo', 'punta', 'este', 'norte', 'litoral', 'interior', 'ciudad', 'pais', 'paises',
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'se[pt]+iembre', 'octubre', 'noviembre', 'diciembre', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado', 'domingo', 'semanas?', 'meses',
].join('|')})$`)

const distinguishes = (term: string) => term.length >= 4 && !/^\d+$/.test(term) && !GENERIC.test(term)

/** Todas las palabras de un texto que distinguen un tema. También las que el archivo no usó nunca. */
export const topicTerms = (text: string, frequency: (term: string) => number): MatchTerm[] =>
  terms(text).filter(distinguishes).map(term => ({ term, rare: frequency(term) < RARE_SHARE }))

/**
 * Las palabras que distinguen un texto oficial, de la menos frecuente a la más frecuente.
 * `frequency` dice en qué parte de las notas aparece cada una, de 0 a 1.
 */
export function distinctiveTerms(text: string, frequency: (term: string) => number, max = 8): MatchTerm[] {
  return terms(text)
    .map(term => ({ term, share: frequency(term) }))
    // Un número suelto une temas que no tienen nada que ver. Una palabra que ningún titular usa no junta notas.
    .filter(({ term, share }) => distinguishes(term) && share > 0)
    .sort((a, b) => a.share - b.share || b.term.length - a.term.length)
    .slice(0, max)
    .map(({ term, share }) => ({ term, rare: share < RARE_SHARE }))
}

const shared = (words: string[], matchTerms: MatchTerm[]) => matchTerms.filter(({ term }) => words.some(w => sameWord(w, term)))

/** Cuántas de esas palabras tiene el texto. */
export const countShared = (text: string, matchTerms: MatchTerm[]): number => shared(terms(text), matchTerms).length

/** El titular tiene todas esas palabras. */
export const hasAll = (title: string, matchTerms: MatchTerm[]): boolean => countShared(title, matchTerms) === matchTerms.length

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

export const voteKey = (videoId: string, { t }: Pick<IParlVote, 't'>) => `voto:${videoId}:${t}`

/** El asunto viene de los subtítulos: a veces en minúscula y con una comilla que no cierra. */
function subjectText(subject: string): string {
  const text = subject.trim()
  const closed = (text.match(/"/g)?.length ?? 0) % 2 ? `${text}"` : text
  return closed.charAt(0).toUpperCase() + closed.slice(1)
}

export function voteEvent(session: { videoId: string, chamber: string, sessionDate: Date }, vote: Pick<IParlVote, 't' | 'inFavor' | 'present' | 'subject'>): TrackingEvent {
  const chamber = CHAMBER[session.chamber] ?? { es: session.chamber, en: session.chamber }
  const subject = subjectText(vote.subject)
  return {
    key: voteKey(session.videoId, vote),
    date: session.sessionDate,
    kind: 'votacion',
    text: `${chamber.es}: ${vote.inFavor} votos en ${vote.present}. ${subject}`,
    textEn: `${chamber.en}: ${vote.inFavor} votes out of ${vote.present}. ${subject}`,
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
