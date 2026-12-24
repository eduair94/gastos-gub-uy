/** Una fuente como la guardan los datos: medio, título, enlace y fecha. */
export interface PressSource {
  outlet: string
  title: string
  url: string
  date?: string | undefined
}

/**
 * La misma fuente como la pinta `<InvSources>`, que muestra `label`.
 *
 * Pasarle el dato crudo no daba error: publicaba el enlace sin texto. Las doce
 * fuentes de «Vivienda promovida» salieron en blanco así.
 */
export function pressSourceItem(s: PressSource): { label: string, url: string, note?: string } {
  return { label: `${s.outlet} — ${s.title}`, url: s.url, ...(s.date && { note: s.date }) }
}
