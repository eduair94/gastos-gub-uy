/**
 * Decide si el texto de un seguimiento automático se publica. Es puro.
 *
 * Nadie lee ese texto antes de que salga. Por eso cada regla compara contra el texto oficial, y ante la
 * duda rechaza: un tema que no se abre cuesta menos que una afirmación falsa sobre una persona.
 */
import { MARKETING, PROHIBIDAS } from '../daily/verify'
import type { Bilingual } from '../types/tracking'
import type { OfficialFact, OfficialKind } from './official'
import { isExcluded } from './political'
import { foldText } from './text'

export interface TrackingTexts { title: Bilingual, question: Bilingual, summary: Bilingual, unknowns: Bilingual[] }

/** Lo que el modelo leyó, y lo único que su texto puede afirmar. */
export interface OfficialText { fact: OfficialFact, body: string }

/** El pedido al modelo. Sólo admite el documento oficial: por tipo, acá no entra una nota de prensa. */
export function modelInput({ fact, body }: OfficialText): string {
  return [
    `Fuente: ${fact.sourceName}`,
    `Fecha: ${fact.date.toISOString().slice(0, 10)}`,
    `Título: ${fact.title}`,
    ...(fact.summary ? [`Resumen: ${fact.summary}`] : []),
    `Texto:\n${body.slice(0, 12_000)}`,
  ].join('\n')
}

const NUMBER_WORDS: Record<string, number> = {
  dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, quince: 15, veinte: 20, treinta: 30, cien: 100,
  two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, hundred: 100,
}
/** Una proporción es una cifra aunque no tenga dígitos. */
const PROPORTION = /\b(?:mitad|doble|triple|duplic\w+|triplic\w+|un tercio|half|double[ds]?|tripled?|one third|a third)\b/

/** «20.584» y «20,584» son la misma cifra: tres dígitos después del signo son miles. «4,6» y «4.6» también, pero no son 46. */
function canonicalNumber(raw: string): string {
  const [, whole, decimals] = /^(.*?)(?:[.,](\d{1,2}|\d{4,}))?$/.exec(raw)!
  return `${whole!.replace(/[.,]/g, '').replace(/^0+(?=\d)/, '')}${decimals ? `.${decimals.replace(/0+$/, '')}` : ''}`.replace(/\.$/, '')
}

function numbersIn(text: string): Set<string> {
  const digits = [...text.matchAll(/\d+(?:[.,]\d+)*/g)].map(m => canonicalNumber(m[0]))
  const words = foldText(text).split(' ').flatMap(w => (NUMBER_WORDS[w] ? [String(NUMBER_WORDS[w])] : []))
  return new Set([...digits, ...words])
}

/** Partidos y bloques, con mayúscula o sin ella. */
const PARTIES = /\b(?:frente amplio|frenteamplist\w+|broad front|partido (?:nacional|colorado|independiente)|(?:national|colorado|independent) party|cabildo abierto|identidad soberana|blancos|nacionalistas?|coloradas?|colorados?|oficialismo|oposicion|coalicion|ruling party|opposition|coalition)\b/g

/** Palabras con mayúscula que no nombran a nadie nuevo. */
const PLAIN_CAPITALS = new Set(foldText('Uruguay Uruguayan Presidencia Presidency Spanish January February March April May June July August September October November December').split(' '))

/** La traducción de un cargo o un organismo vale sólo si el original está en el texto oficial. */
const TRANSLATED: Record<string, string> = {
  ministry: 'ministerio', ministries: 'ministerio', minister: 'ministr', president: 'president', house: 'represent|diputad|camara', representatives: 'represent|diputad', representative: 'represent|diputad', deputy: 'diputad',
  senate: 'senado', senator: 'senador', parliament: 'parlament|legislativ', assembly: 'asamblea', executive: 'ejecutiv', branch: 'poder', government: 'gobierno', state: 'estado', republic: 'republica',
  law: 'ley', act: 'ley', decree: 'decreto', article: 'articulo', bank: 'banco', central: 'central', court: 'tribunal|corte', budget: 'presupuesto|rendicion', national: 'nacional', office: 'oficina', agency: 'agencia', institute: 'instituto', day: 'dia', plan: 'plan',
  economy: 'economia', finance: 'finanzas|financ', education: 'educacion', culture: 'cultura', health: 'salud', interior: 'interior', defense: 'defensa', defence: 'defensa', foreign: 'exterior', affairs: 'relaciones|asuntos', environment: 'ambiente', housing: 'vivienda', labor: 'trabajo', labour: 'trabajo', social: 'social', security: 'seguridad', development: 'desarrollo', industry: 'industria', energy: 'energia', mining: 'mineria', transport: 'transporte', works: 'obras', public: 'public', livestock: 'ganaderia', agriculture: 'agricultura', fisheries: 'pesca', tourism: 'turismo', sport: 'deporte',
}

/** Quienes un modelo nombraría de memoria. El archivo de titulares agrega el resto. */
const PUBLIC_FIGURES = new Set(foldText(`Orsi Cosse Mujica Vazquez Lacalle Argimon Sanguinetti Bordaberry Batlle Delgado Ripoll Ojeda Manini Rios Mieres Salle
  Oddone Arbeleche Astori Bergara Sanchez Lustemberg Lubetkin Negro Fratti Cardona Mahia Civila Etcheverry Castillo Menendez Lazo Ortuno Heber Larranaga Bustillo`).split(' '))

/**
 * Las palabras que los titulares escriben con mayúscula en medio de la frase: «Orsi», nunca «orsi».
 * Lo cuenta el código. Sirve para reconocer un nombre cuando abre una oración.
 */
export function namesInHeadlines(titles: string[]): Set<string> {
  const upper = new Map<string, number>()
  const lower = new Set<string>()
  for (const title of titles) {
    // Un titular todo en mayúsculas no distingue un nombre.
    if (title === title.toUpperCase()) continue
    for (const part of title.split(/(?<=[.?!:;»«"“”¿¡|])\s*/)) {
      for (const [i, word] of (part.match(/\p{L}{3,}/gu) ?? []).entries()) {
        const folded = foldText(word)
        if (!/^\p{Lu}/u.test(word)) lower.add(folded)
        else if (i > 0) upper.set(folded, (upper.get(folded) ?? 0) + 1)
      }
    }
  }
  return new Set([...upper.keys()].filter(w => !lower.has(w)))
}

/** Los nombres propios de un texto que no están en el texto oficial. */
function unknownNames(text: string, official: Set<string>, names: Set<string>): string[] {
  const out: string[] = []
  for (const sentence of text.split(/(?<=[.?!:;»«"“”¿¡])\s*|\n/)) {
    const words = sentence.match(/[\p{L}\d]+/gu) ?? []
    for (const [i, word] of words.entries()) {
      if (!/^\p{Lu}/u.test(word)) continue
      const folded = foldText(word)
      if (official.has(folded) || PLAIN_CAPITALS.has(folded)) continue
      // La primera palabra lleva mayúscula siempre. Es un nombre si los titulares la usan como nombre, o si es una sigla.
      if (i === 0 && !names.has(folded) && !PUBLIC_FIGURES.has(folded) && !/^\p{Lu}{2,}$/u.test(word)) continue
      const original = TRANSLATED[folded]
      if (original && [...official].some(w => new RegExp(`^(?:${original})`).test(w))) continue
      out.push(word)
    }
  }
  return out
}

const VOTE = /\b(?:vot(?:o|os|aron|ar|aba|aban|ando|acion|aciones|es|ed|ing)|vote|a favor|en contra|respald\w+|apoy\w+|rechaz\w+|in favou?r|against|support(?:ed|s)?|reject(?:ed|s)?|back(?:ed|s))\b/
const VOTER = /\b(?:partido|bancada|legislador\w*|senador\w*|diputad[oa]s?|party|parties|caucus|lawmakers?|legislators?|senators?|representatives?|deputies|deputy)\b/

/** Adjetivos y verbos que opinan. Se comparan sin tildes. */
const OPINION = /\b(?:polemic\w+|controver\w+|cuestionad\w+|cuestionable|grave\w*|lamentable\w*|vergonz\w+|insolit\w+|absurd\w+|injust\w+|excesiv\w+|abusiv\w+|preocupante\w*|sospechos\w+|turbi\w+|arbitrari\w+|innecesari\w+|important\w+|clave|crucial|key|fundamental\w*|ambicios\w+|ambitious|significativ\w+|significant\w*|questionable|shameful|unfair|excessive|worrying|suspicious|historic\w*|unprecedented|inedit\w+|lobby\w*|privilegi\w+|privileges?)\b/
const VERDICT_EN = /\b(?:illegal\w*|unlawful\w*|irregular\w*|frauds?|fraudulent|corrupt\w*|crimes?|bribes?|stole|theft|embezzl\w+|collusion|cronyism|overpric\w+|scandal\w*|shocking|alarming)\b/

/** Una intención es de quien la tiene. Un documento no prueba para qué se hizo algo. */
const INTENT = /\b(?:para (?:proteger|favorecer|beneficiar|perjudicar|ocultar|evitar|impedir|frenar|ayudar|premiar|castigar)|a cambio de|con (?:el fin|el objetivo|la intencion|el proposito) de|busca[n]? \w+|pretende[n]?|in exchange for|in order to|to (?:protect|favou?r|benefit|harm|hide|prevent|avoid|stop|help|reward|punish)|aim(?:s|ed)? (?:to|at)|seek(?:s|ing)? to|intend(?:s|ed)? to)\b/

/** Quién lo dijo. El resumen tiene que nombrar su fuente. */
const ATTRIBUTION: Record<OfficialKind, RegExp> = {
  'presidencia': /\bpresiden(?:cia|cy)\b/,
  'norma': /\b(?:ley|decreto|law|decree)\b/,
  'pedido-informes': /\b(?:pedido|pidio|pregunto|request|requested|asked)\b/,
}

const LIMITS = { title: [12, 110], question: [15, 160], summary: [40, 420], unknowns: [20, 240] } as const

/** Los motivos para no publicarlo. Vacío = se publica. `names` sale de `namesInHeadlines`. */
export function verifyTracking(texts: TrackingTexts, { fact, body }: OfficialText, names: Set<string> = new Set()): string[] {
  const reasons: string[] = []
  const source = `${fact.title}\n${fact.summary}\n${fact.sourceName}\n${body}\n${fact.date.toISOString().slice(0, 10)}`
  const official = new Set(foldText(source).split(' '))
  const officialFolded = foldText(source)
  const officialNumbers = numbersIn(source)

  if (!texts.unknowns?.length) reasons.push('no declara qué falta saber')

  for (const lang of ['es', 'en'] as const) {
    const fields: [keyof typeof LIMITS, string][] = [
      ['title', texts.title?.[lang] ?? ''], ['question', texts.question?.[lang] ?? ''], ['summary', texts.summary?.[lang] ?? ''],
      ...(texts.unknowns ?? []).map((u): [keyof typeof LIMITS, string] => ['unknowns', u?.[lang] ?? '']),
    ]
    for (const [name, value] of fields) {
      const [min, max] = LIMITS[name]
      if (value.trim().length < min || value.length > max) reasons.push(`${lang}.${name}: ${value.trim().length} caracteres, fuera de ${min} a ${max}`)
    }
    if (!/\?$/.test((texts.question?.[lang] ?? '').trim())) reasons.push(`${lang}.question no es una pregunta`)

    const whole = fields.map(([, value]) => value).join('\n')
    const folded = foldText(whole)

    for (const n of numbersIn(whole)) if (!officialNumbers.has(n)) reasons.push(`${lang}: la cifra ${n} no está en el texto oficial`)
    // «87,01» leído en inglés es otra cifra, y «87.01» en español también.
    const decimal = (lang === 'es' ? /\d\.\d{1,2}(?!\d)/ : /\d,\d{1,2}(?!\d)/).exec(whole)?.[0]
    if (decimal) reasons.push(`${lang}: signo decimal del otro idioma en «${decimal}»`)
    const proportion = PROPORTION.exec(folded)?.[0]
    if (proportion && !officialFolded.includes(proportion)) reasons.push(`${lang}: la proporción «${proportion}» no está en el texto oficial`)

    for (const name of new Set(unknownNames(whole, official, names))) reasons.push(`${lang}: «${name}» no está en el texto oficial`)
    // En inglés un partido ya nombrado en español lleva su traducción: se rechaza igual.
    for (const [party] of folded.matchAll(PARTIES)) if (!officialFolded.includes(party)) reasons.push(`${lang}: nombra «${party}», que no está en el texto oficial`)

    // Oración por oración: «votación» y «diputado» en dos frases distintas no dicen quién votó qué.
    for (const sentence of whole.split(/[.?!\n]/).map(foldText)) {
      if (VOTE.test(sentence) && (VOTER.test(sentence) || sentence.search(PARTIES) >= 0)) reasons.push(`${lang}: dice cómo votó alguien: «${sentence.slice(0, 80)}»`)
    }

    for (const re of [...PROHIBIDAS, ...MARKETING]) if (re.test(whole)) reasons.push(`${lang}: palabra que dicta un fallo o vende: ${re.source}`)
    for (const re of [VERDICT_EN, OPINION]) {
      const word = re.exec(folded)?.[0]
      if (word) reasons.push(`${lang}: palabra que opina: «${word}»`)
    }
    const intent = INTENT.exec(folded)?.[0]
    if (intent) reasons.push(`${lang}: afirma una intención: «${intent}»`)
    if (isExcluded({ title: whole, section: null })) reasons.push(`${lang}: toca un tema excluido`)
    if (!ATTRIBUTION[fact.kind].test(foldText(texts.summary?.[lang] ?? ''))) reasons.push(`${lang}.summary no dice de quién es la información`)
  }
  return reasons
}
