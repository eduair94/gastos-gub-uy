import { createError, defineEventHandler, getQuery } from 'h3'
import { useNitroApp, useRuntimeConfig, useStorage } from '#imports'
import { htmlToText, mainContent, splitText } from '../../utils/html-text'
import { toInt } from '../../utils/query'
import { createSharedCache } from '../../utils/shared-cache'
import { findSitePage } from '../../utils/site-pages'
import { createSemaphore } from '../../utils/ssr-semaphore'

/**
 * El texto de una página escrita del sitio, en Markdown.
 *
 * Las investigaciones están escritas en componentes, con sus cifras leídas de la base. La única copia
 * completa del texto es la página renderizada. Este endpoint la renderiza adentro del proceso y le saca
 * el texto.
 *
 * Un render reserva unos 21 MB y los de adentro no pasan por el semáforo de páginas. Por eso acá hay un
 * cupo propio, una caché de una hora y una lista cerrada de direcciones.
 */
const PART_CHARS = 12_000
const HOUR = 60 * 60_000

const renders = createSemaphore(2, 8, 10_000)

const pageText = createSharedCache<string>({
  prefix: 'site-page-v1',
  freshMs: HOUR,
  keepMs: 24 * HOUR,
  maxEntries: 100,
  isComplete: text => text.length > 0,
  store: () => useStorage('apiCache'),
})

async function renderText(path: string, site: string): Promise<string> {
  if (!await renders.acquire()) throw createError({ statusCode: 503, statusMessage: 'Demasiadas lecturas a la vez. Probá en unos segundos.' })
  try {
    // Sin la cookie de quien pregunta: el texto se guarda y lo leen todos.
    const response = await useNitroApp().localFetch(path, { headers: { accept: 'text/html' } })
    if (!response.ok) throw createError({ statusCode: 502, statusMessage: `La página contestó ${response.status}` })
    return htmlToText(mainContent(await response.text()), site)
  }
  finally {
    renders.release()
  }
}

export default defineEventHandler(async (event) => {
  const query = getQuery(event)
  const requested = String(query.path ?? '')
  const page = findSitePage(requested)
  if (!page) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Not a written page. Find its path with /api/site/search?q=',
    })
  }
  const site = (useRuntimeConfig(event).public.siteUrl as string).replace(/\/$/, '')
  const { data, at } = await pageText(page.path, () => renderText(page.path, site))
  const parts = splitText(data, PART_CHARS)
  const part = toInt(query.part, 1, 1, parts.length)
  return {
    success: true,
    data: {
      path: page.path,
      url: `${site}${page.path}`,
      title: page.title,
      description: page.description,
      part,
      parts: parts.length,
      text: parts[part - 1],
      renderedAt: new Date(at).toISOString(),
    },
  }
})
