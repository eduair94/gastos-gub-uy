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

/** Quien ocupa un cargo. Su familia es vida privada. «Los hijos de trabajadores rurales» no lo es. */
const POST = '(?:el |la |un |una |ex )?(?:ex)?(?:presiden\\w+|vicepresiden\\w+|ministr[oa]|senador\\w*|diputad[oa]|intendent[ea]|edil\\w*|alcald\\w+|jerarca|canciller|legislador\\w*|orsi|cosse|lacalle)'

const EXCLUDED_SECTION = /policial|sucesos|necrolog|obituario|justicia|judicial|seguridad|crimen|penal/

/**
 * Causas penales, muertes, salud y vida privada de una persona. Un error ahí daña a alguien.
 *
 * La lista sobra a propósito: una nota de más afuera no le hace mal a nadie.
 */
const EXCLUDED_WORDS = new RegExp([
  // penal y judicial
  'imputad\\w*', 'imputacion\\w*', 'imput(?:a|o|an|ar|aron)', 'formaliz\\w+', 'conden[ao]\\w*', 'prision', 'pres[oa]s?', 'carcel\\w*', 'deten(?:id\\w*|cion\\w*)', 'detuv\\w+', 'arrest\\w+', 'capturad\\w+', 'profug\\w+', 'extradi\\w+', 'encarcel\\w+', 'reclus\\w+', 'penitenciari\\w+', 'libertad (?:condicional|anticipada|vigilada)', '(?:prision|arresto|detencion) domiciliari[oa]', 'tobillera\\w*', 'interpol', 'desafuer\\w+', 'fueros', 'inhabilitad[oa]s?',
  'fiscalias?', '(?:el|la|un|una|los|las|al|del|ex) fiscal(?:es)?', '^fiscal(?:es)?', 'fiscal de (?:corte|la nacion|homicid\\w*|delit\\w*|estupef\\w*|flagrancia|turno)', 'exfiscal(?:es)?',
  'indag\\w+', 'procesad[oa]s?', 'proces(?:an|aron|ar) a', 'procesamiento', 'acus(?:a|o|an|aron|ar|ad[oa]s?|acion\\w*)', 'investig(?:ad[oa]s? por|an a|aron a|aran a)', 'sospech\\w+', 'presunt\\w+', '(?<!por )supuest[oa]s?', 'denunci\\w+', 'querella\\w*', 'demand(?:a|o|an|aron|ara) (?:a|al|contra)', 'demandad[oa]s? por', 'embarg(?:a|o|an|aron|ad[oa]s?|ar)', 'juzga(?:n|do|da|ron|r)?', 'citad[oa]s? por (?:la |el )?(?:fiscal\\w*|juez\\w*|justicia)',
  'irregular\\w*', 'ilicit\\w+', 'ilegal\\w*', 'corrup\\w+', 'coimas?', 'soborn\\w*', 'lavado', 'fraud\\w+', 'malvers\\w+', 'peculado', 'enriquecimiento', 'conflictos? de interes(?:es)?', 'nepotismo', 'conjuncion del interes', 'abuso\\w*', 'acoso',
  'delit\\w*', 'delincuen\\w*', 'crimen\\w*', 'crimin\\w+', 'penal(?:es)?', 'judicial\\w*', 'juicios?', 'juez', 'jueza', 'juzgado', '(?:la|ante) justicia(?! social)', 'sentencia(?:s|d[oa]s?)?', 'fallo (?:judicial|contra|a favor)', 'tribunal(?:es)? de apelaciones', 'declar(?:o|a|an|aron|ara) (?:ante|como)', 'a declarar', 'absuel\\w+', 'absolv\\w+', 'sobresei\\w+', 'culpab\\w+', 'inocen\\w+', 'allan\\w+', 'narco\\w*', 'drogas?', 'cocaina', 'estafa\\w*', 'extorsi\\w+', 'chantaj\\w+', 'contraband\\w+', 'falsific\\w+', 'usur\\w+', 'estupefac\\w+', 'pedofil\\w+', 'pornogra\\w+', 'proxenet\\w+', 'trata de (?:personas|blancas|mujeres|menores)', 'rehen\\w*', 'espirometri\\w+', 'ebri[oa]s?', 'borrach\\w+', 'alcoholizad[oa]s?', 'rob(?:o|os|aron|ad[oa]s?)', 'hurt\\w+', 'sustra\\w+', 'rapin\\w*', 'secuestr\\w*', 'desaparecid[oa]s?', 'tirote\\w*', 'bal(?:as?|azos?|acera\\w*|ead\\w*|ear\\w*|eo|ean)', 'golpiza\\w*', 'golpead[oa]s?', 'golpe(?:ar\\w*|o|a|an) al?', 'paliza', 'atentad\\w+', 'atac(?:o|an|aron|ad[oa]s?) a', 'incidente armado', 'armad[oa]s? con', 'sumari\\w+', 'pericia\\w*',
  // muerte y daño
  'homicidi\\w*', 'asesin\\w*', 'mat(?:o|a|an|aron|ar|ad[oa]s?)', 'femicid\\w*', 'violencia\\w*', 'agred\\w+', 'agresion\\w*', 'maltrat\\w+', 'amenaz\\w+', 'apunal\\w+', 'disparos', 'a tiros', 'muri\\w+', 'muer[ea]n?', 'mor(?:ir|tal\\w*)', 'muert\\w*', 'fallec\\w*', 'suicid\\w*', 'velatorio', 'vela(?:n|ron) al?', 'velorio', 'sepelio', 'sepult\\w+', 'entierro', 'inhum\\w+', 'funeral\\w*', 'funebres?', 'exequias', 'honras', 'ultimo adios', 'adios a', 'deceso\\w*', 'obito', 'sin vida', '(?:perdi\\w+|perder) la vida', 'dej(?:o|aron) de existir', 'duelo', 'luto', 'condolencias?', '(?:con|profundo|hondo) pesar', 'pesar por', 'postum[oa]s?', 'legado de', 'desp(?:edir|id\\w+|iden) al?', 'se nos fue', 'restos de', 'cadaver\\w*', 'autopsia\\w*', '(?:hall|encontr)\\w+ (?:el|un|los|dos) cuerpos?', 'intoxic\\w+', 'hir(?:io|ieron|iendo)', 'victimas?', 'herid[oa]s?', 'lesionad\\w+', 'ahog\\w+', 'atropell\\w*', 'choques?', 'siniestro\\w*', 'accident\\w*', 'tragedia\\w*', 'violacion\\w*', 'viol(?:o|ada|adas|aron)',
  // salud y vida privada
  'intern(?:ad[oa]s?|aron|aran|ar|acion(?:es)?)', 'intern(?:a|an) al?', '(?:opera|operan) al?', 'hospitaliz\\w+', 'operad[oa]s?', 'operaron', '(?:se|lo|la) oper(?:o|a|ara)', 'cuidados? intensivos?', 'terapia intensiva', 'sanatorio', 'quimioterapia', 'radioterapia', 'dio a luz', 'intervenid[oa] quirurgicamente', 'quirurgic\\w+', 'cirugia\\w*', 'diagnosticad[oa]s?', 'le diagnosticaron', 'diagnostico medico', 'enferm(?:o|a|os|as|edad|edades)', '(?:problema|motivo|razon|cuestion|causa|estado|cuadro|licencia|chequeo)\\w* (?:de|por) (?:su )?salud', 'por salud', 'problemas? respiratori\\w+', 'cardiac\\w+', 'arritmia\\w*', 'neumonia', 'descompens\\w+', 'desmay\\w+', 'convalec\\w+', 'trasplant\\w+', 'derrame cerebral', 'estado (?:grave|critico|delicado|reservado)', 'grave estado', 'salud (?:de|del) (?:presidente|expresidente|ministr[oa]|senador\\w*|diputad[oa]|intendent[ea]|orsi)', 'cancer', 'tumor\\w*', 'infarto\\w*', 'acv', 'cti', 'coma', 'estudios medicos', 'chequeos? medicos?', 'parte medico', 'estado de salud', 'licencia medica', 'se somet\\w+', 'tratamiento medico', 'alta medica', 'embaraz\\w*', 'divorci\\w*', 'separacion matrimonial', '(?:ex)?(?:espos[oa]|marido)', 'novi[oa]', 'viud[oa]', 'cunad[oa]', 'suegr[oa]', 'exmujer', 'sus? (?:pareja|ex|mujer|familia|hij[oa]s?|herman[oa]s?|sobrin[oa]s?|niet[oa]s?|madre|padres?)', `(?:pareja|mujer|familia|hij[oa]s?|herman[oa]s?|sobrin[oa]s?|niet[oa]s?|madre|padres?) del? ${POST}`, 'infidel\\w+', 'noviazgo', 'romance', 'casamiento', 'boda', 'adopcion\\w*', 'adoptiv\\w+', 'tenencia', 'patria potestad', 'menor(?:es)? de edad', 'intimidad', 'orientacion sexual', 'sexual\\w*',
].map(w => `\\b(?:${w})\\b`).join('|'))

export function isExcluded({ title, section }: Headline): boolean {
  return EXCLUDED_SECTION.test(foldText(section ?? '')) || EXCLUDED_WORDS.test(foldText(title))
}
