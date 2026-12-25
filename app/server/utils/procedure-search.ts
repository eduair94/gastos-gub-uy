/**
 * Buscar una compra por el número de su procedimiento: «Licitación Pública 5/2021».
 *
 * Es como la nombran el pliego, la prensa y el Tribunal de Cuentas. Hasta el 25-12-2026 esa búsqueda
 * traía «Licitación Abreviada 395972/1/2021»: el índice de texto parte el número en palabras y la
 * frase coincide en el medio de otro. El título exacto tiene índice propio y contesta en milisegundos.
 *
 * Cada organismo numera por su cuenta, así que un número tiene varias compras (22 el del ejemplo).
 * El título sólo está en el llamado. Por eso el resultado se arma con el `ocid`, que trae también la
 * adjudicación.
 */
import { normalizeText } from '../../../shared/utils/text'

/** Los nombres que lleva `tender.title` delante del número, tal cual se guardan. Medido el 25-12-2026. */
export const PROCEDURE_NAMES = [
  'Compra Directa', 'Licitación Abreviada', 'Concurso de Precios', 'Compra por Excepción', 'Licitación Pública',
  'Llamado a Expresiones de Interés', 'Concesión', 'Procedimiento Especial', 'Solicitud de Información', 'Pregón',
  'Convenio Marco', 'Arrendamiento de Obra', 'PFI - Comparación de precios', 'PFI - Contratación directa',
  'PFI - Licitación pública nacional', 'PFI - Licitación pública internacional',
  'Venta/Arrendamiento Directa', 'Venta/Arrendamiento Licitación Abreviada', 'Venta/Arrendamiento Licitación Pública',
  'Venta/Arrendamiento Concurso de Precios', 'Venta/Arrendamiento por Excepción', 'Venta/Arrendamiento por Remate',
] as const

/** Las siglas con que se citan los procedimientos más usados. */
const ABBREVIATIONS: Record<string, string> = {
  cd: 'compra directa',
  la: 'licitacion abreviada',
  lp: 'licitacion publica',
  cp: 'concurso de precios',
}

/** El tipo es opcional. «Nº», «N°» y «Nro.» no son parte del título. Sin `\b`: corta «licitació|n». */
const PROCEDURE = /^(\D*?)(?:(?:^|\s)n(?:[º°]|ro|[uú]m(?:ero)?)?\.?)?\s*([a-z]?\d+(?:\/\d+)?\/(?:19|20)\d\d)$/i

/** Los títulos exactos que puede tener la compra, o null si la frase no es un número de procedimiento. */
export function procedureTitles(phrase: string): string[] | null {
  const match = PROCEDURE.exec(phrase.trim())
  if (!match) return null
  const number = match[2]!.toUpperCase()
  const typed = normalizeText(match[1])
  const kind = ABBREVIATIONS[typed] ?? typed
  const names = PROCEDURE_NAMES.filter(name => ` ${normalizeText(name)} `.includes(kind ? ` ${kind} ` : ' '))
  return names.length ? names.map(name => `${name} ${number}`) : null
}
