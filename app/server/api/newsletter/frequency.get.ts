import { createError, defineEventHandler, getQuery, sendRedirect } from 'h3'
import { unsubscribePageUrl } from '../../utils/email-link'

/**
 * El enlace «Pasate al resumen semanal» de los correos ya enviados. Lleva a la página que confirma.
 *
 * Antes cambiaba la frecuencia acá y redirigía a la página de baja, que daba de baja al cargar:
 * quien pedía menos correo perdía la suscripción entera. La escritura vive en frequency.post.ts.
 */
export default defineEventHandler((event) => {
  if (getQuery(event).to !== 'weekly') {
    throw createError({ statusCode: 400, statusMessage: 'El parámetro `to` debe ser weekly' })
  }
  return sendRedirect(event, unsubscribePageUrl(event, '/newsletter/unsubscribe', { frequency: 'weekly' }), 302)
})
