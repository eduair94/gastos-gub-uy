/**
 * El bloque `Dataset` de schema.org de las fichas.
 *
 * Search Console, 20-12-2026: 3.010 de 5.000 datasets del sitio eran inválidos.
 * En 1.746 la `description` era corta (Google pide 50 a 5.000 caracteres)
 * y en 1.262 faltaba. Otros 3.232 usaban `GovernmentOrganization` como
 * `creator`, y Google sólo acepta `Person` u `Organization`.
 */

/** La licencia con la que ARCE publica los datos de compras. */
export const OPEN_DATA_LICENSE_URL = 'https://www.gub.uy/agencia-reguladora-compras-estatales/datos-y-estadisticas/datos/licencia-datos-abiertos'

/** Quién publica el registro. Firma el dataset cuando el registro no nombra al organismo. */
export const DATASET_SOURCE_NAME = 'Agencia Reguladora de Compras Estatales (ARCE)'

export const DATASET_DESCRIPTION_MIN = 50
export const DATASET_DESCRIPTION_MAX = 5000

/**
 * Une los textos que describen el dataset, sin repetir uno que otro ya contiene.
 * El llamador pasa primero el texto propio del registro y después el generado.
 */
export function datasetDescription(...parts: (string | null | undefined)[]): string {
  const kept: string[] = []
  for (const raw of parts) {
    const text = raw?.trim().replace(/\s+/g, ' ')
    if (!text || kept.some(k => k.includes(text))) continue
    kept.push(/[.!?…]$/.test(text) ? text : `${text}.`)
  }
  const joined = kept.join(' ')
  return joined.length > DATASET_DESCRIPTION_MAX
    ? `${joined.slice(0, DATASET_DESCRIPTION_MAX - 1).trimEnd()}…`
    : joined
}

export interface DatasetLdInput {
  name: string
  description: string
  creator: { '@type': string, 'name'?: string } & Record<string, unknown>
  url?: string
  identifier?: string
  datePublished?: string
  isBasedOn?: string
}

export function datasetLd({ name, description, creator, ...rest }: DatasetLdInput) {
  return {
    '@type': 'Dataset',
    name,
    description,
    creator,
    'license': OPEN_DATA_LICENSE_URL,
    'isAccessibleForFree': true,
    ...Object.fromEntries(Object.entries(rest).filter(([, v]) => v)),
  }
}
