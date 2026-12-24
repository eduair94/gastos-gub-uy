import { createError, defineEventHandler, getQuery } from 'h3'
import { unsubscribeTokenFrom } from '../../utils/body-text'
import { connectToDatabase } from '../../utils/database'
import { UserModel } from '../../../../shared/models/user'

/**
 * Pasa el boletín a un correo por semana, sin login.
 *
 * POR QUÉ EXISTE. Los suscriptos pasaron a cadencia diaria por decisión de producto, sin pedirlo.
 * Sin una salida intermedia, el que se molesta sólo tiene la baja o el botón de spam. La denuncia
 * de spam es peor que la baja: castiga la entrega de todo el resto de la lista.
 *
 * El token es el mismo `unsubscribeToken` que ya identifica al usuario sin sesión.
 *
 * NO CAMBIA `subscribed`. Bajar la cadencia no es darse de baja, y confundirlos pierde un
 * suscriptor que sólo quería menos correo.
 */
export default defineEventHandler(async (event) => {
  const token = await unsubscribeTokenFrom(event)
  if (!token) throw createError({ statusCode: 400, statusMessage: 'Falta token' })
  if (getQuery(event).to !== 'weekly') {
    throw createError({ statusCode: 400, statusMessage: 'El parámetro `to` debe ser weekly' })
  }

  await connectToDatabase()
  const result = await UserModel.updateOne(
    { unsubscribeToken: token },
    { $set: { 'newsletter.frequency': 'weekly', 'newsletter.frequencyChangedAt': new Date() } },
  )
  return { success: true, data: { changed: result.matchedCount > 0 } }
})
