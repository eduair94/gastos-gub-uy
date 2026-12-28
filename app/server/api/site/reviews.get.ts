import { defineEventHandler } from 'h3'
import { useRuntimeConfig, useStorage } from '#imports'
import { parseSiteReviews, type SiteReviews } from '../../../../shared/site-reviews'
import { createSharedCache } from '../../utils/shared-cache'

/**
 * Lo que la gente opina del sitio en Trustpilot, o `null` mientras el dominio no tiene página ahí.
 *
 * El lector de Trustpilot es del dueño. No le pide clave a las cajas de la flota y a las demás les contesta
 * 401. La página aparece sola unas horas después de registrar el dominio. `TRUSTPILOT_READER_URL` lo cambia
 * por uno de prueba.
 */
const HOUR = 60 * 60_000
const TIMEOUT_MS = 10_000
/** La portada no espera más que esto. La lectura sigue por detrás y sirve a la visita siguiente. */
const PATIENCE_MS = 300

const reviews = createSharedCache<{ answered: boolean, page: SiteReviews | null }>({
  prefix: 'site-reviews-v1',
  freshMs: 6 * HOUR,
  keepMs: 7 * 24 * HOUR,
  maxEntries: 1,
  isComplete: ({ answered }) => answered,
  retryMs: HOUR,
  store: () => useStorage('apiCache'),
})

/** Un lector caído no es «sin página»: la portada sigue con lo último que se leyó. */
async function readReviews(host: string) {
  const reader = process.env.TRUSTPILOT_READER_URL || 'https://trustpilot.digitalshopuy.com'
  try {
    const response = await fetch(`${reader}/trustpilot/feedbacks/filtered?domain=${encodeURIComponent(host)}`, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (response.status === 404) return { answered: true, page: null }
    const page = response.ok ? parseSiteReviews(await response.json()) : null
    return { answered: page !== null, page }
  }
  catch (error) {
    console.warn('[site-reviews] el lector no contestó:', (error as Error).message)
    return { answered: false, page: null }
  }
}

export default defineEventHandler(async (event) => {
  const { host } = new URL(useRuntimeConfig(event).public.siteUrl as string)
  const page = await Promise.race([
    reviews(host, () => readReviews(host)).then(({ data }) => data.page),
    new Promise<null>(resolve => setTimeout(resolve, PATIENCE_MS, null)),
  ])
  return { success: true, data: page }
})
