/**
 * Arma el texto de un seguimiento automático y decide si se publica. Es puro.
 *
 * Nadie lee ese texto antes de que salga. Por eso el modelo NO redacta: contesta con números. Elige qué
 * oraciones de una noticia de Presidencia copia el código entre comillas, y qué preguntas de una lista fija
 * quedan abiertas. Una lista de palabras prohibidas no ve «los precios aumentan» cuando el documento dice
 * que no aumentan. Una copia no puede decirlo.
 *
 * Una norma y un pedido de informes no pasan por el modelo. Su PDF es un escaneo: el lector cambia letras,
 * y una cita con una letra cambiada no es una cita. Se publica la ficha de la fuente, con su enlace.
 */
import type { Bilingual } from '../types/tracking'
import type { OfficialFact } from './official'
import { isExcluded } from './political'
import { foldText } from './text'

/** Lo que el modelo leyó. */
export interface OfficialText { fact: OfficialFact, body: string }

/** Lo que el modelo contesta. Llega de afuera: cada campo puede faltar o traer otra cosa. */
export interface ModelAnswer { picks?: unknown, unknowns?: unknown }

/** Sólo una noticia de Presidencia trae oraciones para copiar. */
export const needsModel = ({ kind }: Pick<OfficialFact, 'kind'>): boolean => kind === 'presidencia'

export interface AutoTexts { title: Bilingual, question: Bilingual, summary: Bilingual, unknowns: Bilingual[] }

const MAX_INPUT = 12_000
const MAX_PICKS = 3
const MAX_SUMMARY = 480

/** Las oraciones del documento que entran enteras en un resumen. */
export function sentencesOf(body: string): string[] {
  let size = 0
  return body.replace(/\s+/g, ' ')
    // «n.° 18.211», «Dr. Pérez» y «S.A.» no terminan una oración.
    .split(/(?<=[\p{Ll}\d)»"%][.?!])(?<!\b(?:art|arts|inc|núm|nro|dr|dra|sr|sra|ing|lic|cr|av|ej|etc)\.)\s+(?=[\p{Lu}¿«"])/iu)
    .map(s => s.trim())
    .filter(s => s.length >= 40 && s.length <= 320 && /^[\p{Lu}¿«"]/u.test(s) && /[.?!»"]$/.test(s) && s !== s.toUpperCase())
    .filter(s => (size += s.length) <= MAX_INPUT)
}

/** El pedido al modelo. Sólo admite el documento oficial: por tipo, acá no entra una nota de prensa. */
export function modelInput({ fact, body }: OfficialText): string {
  return [
    `Fuente: ${fact.sourceName}`,
    `Fecha: ${fact.date.toISOString().slice(0, 10)}`,
    `Título: ${fact.title}`,
    ...(fact.summary ? [`Resumen: ${fact.summary}`] : []),
    'Oraciones:',
    ...sentencesOf(body).map((s, i) => `[${i + 1}] ${s}`),
    'Preguntas:',
    ...OPEN_QUESTIONS.map((q, i) => `[${i + 1}] ${q.es}`),
  ].join('\n')
}

const both = (text: string): Bilingual => ({ es: text, en: text })

function cut(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max).replace(/\s+\S*$/, '')}…`
}

/** «MINISTERIO DE ECONOMÍA Y FINANZAS» se publica como «Ministerio de Economía y Finanzas». */
const properCase = (text: string): string =>
  text.toLowerCase().replace(/\p{L}+/gu, w => (/^(?:de|del|la|las|el|los|y|e|a)$/.test(w) ? w : w[0]!.toUpperCase() + w.slice(1)))

const MONTHS = {
  es: ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'setiembre', 'octubre', 'noviembre', 'diciembre'],
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
}

/** El título y el resumen, palabra por palabra del documento. Null si el modelo no eligió ninguna oración válida. */
function quoted({ fact, body }: OfficialText, picks: unknown): Pick<AutoTexts, 'title' | 'summary'> | null {
  if (fact.kind === 'pedido-informes') {
    // La carta de un legislador puede acusar a alguien. Se publica sólo la ficha de Diputados.
    const head = /^Pedido de informes de (.+) a ([^a-z]+)$/.exec(fact.summary)
    const title = head ? `Pedido de informes de ${head[1]} a ${properCase(head[2]!)}` : fact.summary
    return { title: both(cut(title, 140)), summary: { es: `El pedido trata sobre «${fact.title}».`, en: `The request is about, in Spanish: «${fact.title}».` } }
  }
  if (fact.kind === 'norma') {
    const [day, month, year] = [fact.date.getUTCDate(), fact.date.getUTCMonth(), fact.date.getUTCFullYear()]
    return {
      title: both(cut(fact.title, 140)),
      summary: {
        es: `Norma con fecha ${day} de ${MONTHS.es[month]} de ${year}. Presidencia publicó el texto completo. El enlace está en la cronología.`,
        en: `Rule dated ${MONTHS.en[month]} ${day}, ${year}. Presidencia published the full text. The link is in the timeline.`,
      },
    }
  }
  const sentences = sentencesOf(body)
  const chosen: string[] = []
  for (const n of (Array.isArray(picks) ? [...new Set(picks)] : []).slice(0, MAX_PICKS)) {
    const sentence = Number.isInteger(n) ? sentences[(n as number) - 1] : undefined
    if (sentence && [...chosen, sentence].join(' ').length <= MAX_SUMMARY) chosen.push(sentence)
  }
  if (!chosen.length) return null
  // Las comillas de adentro cambian de forma: si no, la cita parece terminar antes.
  const text = chosen.map(s => `«${s.replace(/«/g, '“').replace(/»/g, '”')}»`).join(' ')
  return { title: both(cut(fact.title, 140)), summary: { es: `Presidencia informó: ${text}`, en: `Presidencia reported, in Spanish: ${text}` } }
}

/** Una pregunta que se puede publicar sin redactarla, y las palabras que dicen que el documento la contesta. */
interface OpenQuestion extends Bilingual { answered: RegExp }

export const OPEN_QUESTIONS: OpenQuestion[] = [
  { es: 'Desde cuándo rige.', en: 'When it takes effect.', answered: /\b(?:vigencia|vigente|vigor|rig[ei]\w*|regir\w*|a partir de|desde el)\b/ },
  { es: 'Hasta cuándo dura.', en: 'How long it lasts.', answered: /\b(?:hasta el|hasta que|plazos?|transitori\w+|permanente\w*|durante|vencimiento|vence\w*|por el termino)\b/ },
  { es: 'Cuánto cuesta y quién lo paga.', en: 'How much it costs and who pays for it.', answered: /\b(?:costos?|cuesta\w*|erogacion\w*|presupuest\w+|financi\w+|partidas?|recursos|inversion\w*|millones|a cargo de)\b/ },
  { es: 'A cuántas personas alcanza.', en: 'How many people it covers.', answered: /\d (?:\w+ )?(?:personas|benefici\w+|trabajador\w+|hogares|usuari\w+|familias|funcionari\w+|empresas|clientes)\b/ },
  { es: 'Qué organismo controla que se cumpla.', en: 'Which public body checks that it is obeyed.', answered: /\b(?:fiscaliz\w+|control\w*|inspeccion\w*|supervis\w+|contralor)\b/ },
  { es: 'Qué pasa si alguien no lo cumple.', en: 'What happens if someone does not obey it.', answered: /\b(?:sancion\w*|multas?|incumpl\w+|apercib\w+|suspension|penalidad\w*)\b/ },
  { es: 'Cuándo sale la reglamentación.', en: 'When the detailed rules come out.', answered: /\breglament\w+/ },
  { es: 'Cómo se accede y qué requisitos hay.', en: 'How to get it and what the requirements are.', answered: /\b(?:requisitos?|solicit\w+|inscri\w+|tramit\w+|acreditar|presentar)\b/ },
  { es: 'Cómo se van a medir los resultados.', en: 'How the results will be measured.', answered: /\b(?:resultados?|evaluacion\w*|indicador\w*|monitore\w+|metas?)\b/ },
  // El día que el tema se abre, esto siempre falta saberlo.
  { es: 'Qué efecto tiene en la práctica.', en: 'What effect it has in practice.', answered: /$^/ },
]
/** La respuesta a un pedido de informes no está en el pedido. */
const INFO_REQUEST_UNKNOWN: Bilingual = { es: 'Qué contesta el organismo.', en: 'What the public body answers.' }

function openQuestions({ fact, body }: OfficialText, picks: unknown): Bilingual[] {
  if (fact.kind === 'pedido-informes') return [INFO_REQUEST_UNKNOWN]
  // Busca en el documento entero: el modelo sólo lee el comienzo de uno largo.
  const text = foldText(`${fact.title} ${fact.summary} ${body}`)
  const open = OPEN_QUESTIONS.filter(q => !q.answered.test(text))
  const chosen = (Array.isArray(picks) ? [...new Set(picks)] : []).flatMap(n => open.find(q => OPEN_QUESTIONS.indexOf(q) === Number(n) - 1) ?? [])
  return (chosen.length ? chosen : open).slice(0, 3).map(({ es, en }) => ({ es, en }))
}

/** Los textos del tema, o los motivos para no publicarlo. */
export function buildTexts(official: OfficialText, answer: ModelAnswer): { texts: AutoTexts | null, reasons: string[] } {
  const quote = quoted(official, answer.picks)
  const unknowns = openQuestions(official, answer.unknowns)
  const reasons: string[] = []
  if (!quote) reasons.push('no eligió ninguna oración del documento')
  else if (isExcluded({ title: `${quote.title.es} ${quote.summary.es}`, section: null })) reasons.push('toca un tema excluido')
  return { texts: quote && !reasons.length ? { ...quote, question: quote.title, unknowns } : null, reasons }
}
