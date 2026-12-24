import { defineEventHandler } from 'h3'

/**
 * Responde `HEAD` igual que `GET` en la API y en los RSS.
 *
 * Un archivo `*.get.ts` sólo registra `GET`, así que `HEAD` daba 404. Los monitores de
 * disponibilidad y varios lectores de RSS preguntan con `HEAD` y daban el feed por muerto.
 *
 * Node decide no enviar el cuerpo cuando crea la respuesta, antes de este cambio de método.
 * El nombre ordena después de `0.cors`, que ya acepta `HEAD`.
 */
export default defineEventHandler((event) => {
  if (event.method !== 'HEAD') return
  if (!/^\/(api|rss)\//.test(event.path)) return

  event.node.req.method = 'GET'
  event._method = 'GET'
})
