/**
 * Arma el texto de un seguimiento automático y decide si se publica. Es puro.
 *
 * Nadie lee ese texto antes de que salga. Por eso el modelo NO redacta: contesta con números. Elige qué
 * oraciones de una noticia de Presidencia copia el código entre comillas, y qué preguntas de una lista fija
 * quedan abiertas. Una lista de palabras prohibidas no ve «los precios aumentan» cuando el documento dice
 * que no aumentan. Una copia no puede decirlo.
 *
 * Una norma no pasa por el modelo. Su PDF es un escaneo: el lector cambia letras, y una cita con una letra
 * cambiada no es una cita. Se publica la ficha de la fuente, con su enlace.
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

/** Un punto que no termina la oración: «Dr.», «n.°», «S.A.», «EE.UU.», «J. Pérez». */
const ABBREVIATION = /(?:^|[\s(«“"])(?:(?:\p{L}{1,3}\.)*\p{L}{1,2}|arts?|inc|núm|nro|dra|sra|ing|lic|prof|gral|cnel|etc|aprox|dto|depto|tel|pág|vol|mill|máx|mín|prom|incl|excl|pdte|gob|min|adm|cía|ltda)\.$/iu

/** «Arq.», «Sres.», «Tte.»: una palabra corta con mayúscula puede ser un título. Si era el final, dos oraciones quedan pegadas. */
const SHORT_TITLE = /(?:^|[\s(«“"])\p{Lu}\p{L}{1,4}\.$/u

/** Las oraciones enteras del documento que entran en un resumen. Ante la duda, dos quedan pegadas: media oración puede decir lo contrario. */
export function sentencesOf(body: string): string[] {
  const whole: string[] = []
  for (const piece of body.replace(/\s+/g, ' ').trim().split(/(?<=[.?!][»”")]?) (?=\S)/u)) {
    const last = whole.at(-1)
    if (last !== undefined && (ABBREVIATION.test(last) || SHORT_TITLE.test(last) || !/^[\p{Lu}¿¡«“"]/u.test(piece))) whole[whole.length - 1] = `${last} ${piece}`
    else whole.push(piece)
  }
  let size = 0
  return whole
    .filter(s => s.length >= 40 && s.length <= 320 && /^[\p{Lu}¿¡«“"]/u.test(s) && /[.?!][»”")]?$/.test(s) && s !== s.toUpperCase())
    // «Los siguientes valores: Nafta: 87,01» trae sólo el primero de la lista.
    .filter(s => !/\bsiguientes?\b[^:]*:/i.test(s))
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

const MONTHS = {
  es: ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'setiembre', 'octubre', 'noviembre', 'diciembre'],
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
}

/** El título y el resumen, palabra por palabra del documento. Null si el modelo no eligió ninguna oración válida. */
function quoted({ fact, body }: OfficialText, picks: unknown): Pick<AutoTexts, 'title' | 'summary'> | null {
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
  { es: 'Desde cuándo rige.', en: 'When it takes effect.', answered: /\b(?:vigencia|vigentes?|vigor|rig[ei]\w*|regir\w*|a partir del?|desde el|(?:desde|durante) (?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|se[pt]+iembre|octubre|noviembre|diciembre))\b/ },
  { es: 'Hasta cuándo dura.', en: 'How long it lasts.', answered: /\b(?:hasta el|hasta que|plazos?|transitori\w+|permanente\w*|durante|vencimiento|vence\w*|por el termino)\b/ },
  { es: 'Cuánto cuesta y quién lo paga.', en: 'How much it costs and who pays for it.', answered: /\b(?:costos?|cuesta\w*|erogacion\w*|presupuest\w+|financi\w+|partidas?|recursos|inversion\w*|millones|a cargo del?)\b/ },
  { es: 'A cuántas personas alcanza.', en: 'How many people it covers.', answered: /\d (?:\w+ )?(?:personas|benefici\w+|trabajador\w+|hogares|usuari\w+|familias|funcionari\w+|empresas|clientes)\b/ },
  { es: 'Qué organismo controla que se cumpla.', en: 'Which public body checks that it is obeyed.', answered: /\b(?:fiscaliz\w+|control\w*|inspeccion\w*|supervis\w+|contralor)\b/ },
  { es: 'Qué pasa si alguien no lo cumple.', en: 'What happens if someone does not obey it.', answered: /\b(?:sancion\w*|multas?|incumpl\w+|apercib\w+|suspension|penalidad\w*)\b/ },
  { es: 'Cuándo sale la reglamentación.', en: 'When the detailed rules come out.', answered: /\breglament\w+/ },
  { es: 'Cómo se accede y qué requisitos hay.', en: 'How to get it and what the requirements are.', answered: /\b(?:requisitos?|solicit\w+|inscri\w+|tramit\w+|acreditar|presentar)\b/ },
  { es: 'Cómo se van a medir los resultados.', en: 'How the results will be measured.', answered: /\b(?:resultados?|evaluacion\w*|indicador\w*|monitore\w+|metas?)\b/ },
  // El día que el tema se abre, esto siempre falta saberlo.
  { es: 'Qué efecto tiene en la práctica.', en: 'What effect it has in practice.', answered: /$^/ },
]

/** Las preguntas que ese texto no contesta. Si las contesta todas, queda la última de la lista: la página siempre dice qué falta saber. */
export function stillOpen(unknowns: Bilingual[], text: string): Bilingual[] {
  const open = unknowns.filter(({ es }) => !OPEN_QUESTIONS.find(q => q.es === es)?.answered.test(foldText(text)))
  const { es, en } = OPEN_QUESTIONS.at(-1)!
  return open.length ? open : [{ es, en }]
}

function openQuestions({ fact, body }: OfficialText, picks: unknown): Bilingual[] {
  // Busca en el documento entero: el modelo sólo lee el comienzo de uno largo.
  const text = foldText(`${fact.title} ${fact.summary} ${body}`)
  const open = OPEN_QUESTIONS.filter(q => !q.answered.test(text))
  const chosen = (Array.isArray(picks) ? [...new Set(picks)] : []).flatMap(n => open.find(q => OPEN_QUESTIONS.indexOf(q) === Number(n) - 1) ?? [])
  return (chosen.length ? chosen : open).slice(0, 3).map(({ es, en }) => ({ es, en }))
}

export const EXCLUDED_REASON = 'toca un tema excluido'

/** El documento entero toca un tema excluido: una causa penal puede estar en un párrafo que nadie eligió. */
export const isExcludedDocument = ({ fact, body }: OfficialText): boolean =>
  isExcluded({ title: `${fact.title}. ${fact.summary}. ${needsModel(fact) ? body : ''}`, section: null })

/** Los textos del tema, o los motivos para no publicarlo. */
export function buildTexts(official: OfficialText, answer: ModelAnswer): { texts: AutoTexts | null, reasons: string[] } {
  const quote = quoted(official, answer.picks)
  const unknowns = openQuestions(official, answer.unknowns)
  const reasons: string[] = []
  if (isExcludedDocument(official)) reasons.push(EXCLUDED_REASON)
  else if (!quote) reasons.push('no eligió ninguna oración del documento')
  return { texts: quote && !reasons.length ? { ...quote, question: quote.title, unknowns } : null, reasons }
}
