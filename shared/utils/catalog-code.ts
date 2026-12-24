/**
 * Los códigos que significan «sin catalogar». El 36 % de los renglones adjudicados trae `0`: ahí caen
 * un seguro de tractor y un servicio profesional. No es un artículo y no tiene página de producto.
 */
export const NO_CATALOG_CODES = ['0', '', 'UNKNOWN']

/** El código de catálogo de un renglón, o '' si el renglón no está catalogado. */
export function catalogCode(raw: string | null | undefined): string {
  const code = raw?.trim() ?? ''
  return NO_CATALOG_CODES.includes(code) ? '' : code
}
