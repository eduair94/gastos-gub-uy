/**
 * Qué nota habla de política uruguaya, y cuál nunca entra en un seguimiento.
 *
 * Las dos reglas miran sólo el titular y la sección. Las corre el código: un titular de un medio no
 * llega a un modelo.
 */
import { foldText } from './text'

interface Headline { title: string, section: string | null }

const POLITICAL_SECTION = /politic|parlament|gobierno/
/** Otro país, un cuadro o la farándula también dicen «gobierno» y «colorado». */
const OTHER_SECTION = /mundo|internacional|deport|futbol|basquet|espectacul|tevecine|farandula|turismo|horoscop|quiniela/

const POLITICAL_WORDS = new RegExp([
  'parlament\\w*', 'diputad[oa]s?', 'senador(?:es|as?)?', 'senado', 'camara de (?:diputados|representantes|senadores)',
  'ministr[oa]s?', 'ministerios?', 'subsecretari[oa]s?', 'orsi', 'presidencia', 'consejo de ministros', 'torre ejecutiva', 'poder ejecutivo',
  'proyectos? de ley', 'ley de', 'decretos?', 'interpel\\w+', 'pedidos? de informes?', 'rendicion de cuentas', 'presupuesto nacional',
  'frente amplio', 'partido (?:nacional|colorado|independiente)', 'cabildo abierto', 'identidad soberana', 'coalicion republicana', 'oposicion',
  'intendent[ea]s?', 'intendencias?', 'junta departamental', 'ediles?', 'jutep', 'tribunal de cuentas', 'referendum', 'plebiscito',
].map(w => `\\b(?:${w})\\b`).join('|'))

/** Sin sección, «gobierno» solo no dice de qué país. */
const FOREIGN = /\b(?:trump|milei|lula|maduro|petro|netanyahu|putin|eeuu|estados unidos|argentin\w+|brasil\w*|venezuela|israel|gaza|cuba|china)\b/

export function isPolitical({ title, section }: Headline): boolean {
  const where = foldText(section ?? '')
  if (isElsewhere({ section })) return false
  const text = foldText(title)
  return POLITICAL_SECTION.test(where) || POLITICAL_WORDS.test(text) || (/\bgobierno\b/.test(text) && !FOREIGN.test(text))
}

/** La nota es de otro país o de otra cosa, según la sección que le puso el medio. */
export const isElsewhere = ({ section }: Pick<Headline, 'section'>): boolean => OTHER_SECTION.test(foldText(section ?? ''))

const EXCLUDED_SECTION = /policial|sucesos|necrolog|obituario/

/** Causas penales, muertes, salud y vida privada de una persona. Un error ahí daña a alguien. */
const EXCLUDED_WORDS = new RegExp([
  // penal
  'imputad\\w*', 'imputacion\\w*', 'imput(?:a|o|an|aron)', 'formaliz\\w+', 'conden[ao]\\w*', 'prision', 'preso', 'presa', 'carcel', 'detenid\\w*',
  'fiscalia', '(?:el|la|un|una|los|las|al|del|ex) fiscal(?:es)?', '^fiscal(?:es)?', 'fiscal de (?:corte|la nacion|homicid\\w*|delit\\w*|estupef\\w*|flagrancia|turno)', 'exfiscal(?:es)?', 'indag\\w+', 'procesad[oa]s?', 'proces(?:an|aron) a', 'procesamiento', 'acusad[oa]s?', 'investigad[oa]s? por', 'denuncia(?:n|ron|do|da|dos|das)? por', 'abuso de funciones', 'acoso sexual', 'denuncia(?:s)? penal(?:es)?', 'delitos?', 'homicidi\\w*', 'asesin\\w*', 'mato', 'femicid\\w*', 'abuso sexual', 'violacion(?:es)? sexual(?:es)?', 'narcotrafic\\w*', 'estafa\\w*', 'juicio',
  // muerte
  'murio', 'murieron', 'muertes?', 'muert[oa]s?', 'fallec\\w*', 'suicid\\w*', 'velatorio', 'velorio', 'despidieron a', 'despiden a', 'restos de',
  // salud y vida privada
  'internad[oa]', 'hospitalizad[oa]', 'operad[oa] de', 'cirugia', 'diagnosticad[oa]', 'cancer', 'embaraz\\w*', 'divorci\\w*', 'su (?:pareja|esposa|esposo|hij[oa])', 'casamiento',
].map(w => `\\b(?:${w})\\b`).join('|'))

export function isExcluded({ title, section }: Headline): boolean {
  return EXCLUDED_SECTION.test(foldText(section ?? '')) || EXCLUDED_WORDS.test(foldText(title))
}
