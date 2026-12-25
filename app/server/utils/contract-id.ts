/**
 * Los `id` de la base que puede nombrar una dirección, del más probable al menos probable.
 *
 * La gente pega el número que ve en Compras Estatales (`1210976`) o un enlace que un chat cerró
 * con una coma o un paréntesis. Las tres formas daban 404 con la compra en la base.
 * Un `ocid` nombra varias etapas: gana la adjudicación, que es la que tiene proveedor y monto.
 */
export function contractIdCandidates(raw: string): string[] {
  const clean = raw.trim().replace(/[\s.,;:!?)\]}>"'»”’…]+$/u, '').toLowerCase()
  const number = /^(?:ocds-[a-z0-9]+-)?([a-z]?\d{1,9})$/.exec(clean)?.[1]
  return [...new Set([raw, clean, ...(number ? [`adjudicacion-${number}`, `llamado-${number}`] : [])])].filter(Boolean)
}
