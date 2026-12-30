import type { Auth } from 'firebase-admin/auth'
import { AgreementFollowModel } from '../../../shared/models/agreement_follow'
import { AnomalyFeedbackModel } from '../../../shared/models/anomaly_feedback'
import { ApiKeyModel } from '../../../shared/models/api_key'
import { AssistantChatModel } from '../../../shared/models/assistant_chat'
import { AssistantImageModel } from '../../../shared/models/assistant_image'
import { NewsletterDeliveryModel } from '../../../shared/models/newsletter_delivery'
import { NotificationModel } from '../../../shared/models/notification'
import { PushSubscriptionModel } from '../../../shared/models/push_subscription'
import { SavedCallModel } from '../../../shared/models/saved_call'
import { SiteFeedbackModel } from '../../../shared/models/site_feedback'
import { SupplierContactModel } from '../../../shared/models/supplier_contacts'
import { UserModel } from '../../../shared/models/user'
import { WatchModel } from '../../../shared/models/watch'
import { WebhookDeliveryModel } from '../../../shared/models/webhook_delivery'
import { WebhookSubscriptionModel } from '../../../shared/models/webhook_subscription'
import { suppress } from '../../../src/jobs/campaign/suppression'
import { adminAuth } from './firebase-admin'
import { sessionEnded } from './session'

/** Las colecciones con filas de una persona. Una colección nueva con `userId` va en esta lista: lo exige el test. */
const OWNED = [
  AgreementFollowModel, AnomalyFeedbackModel, ApiKeyModel, AssistantChatModel, AssistantImageModel, NewsletterDeliveryModel, NotificationModel,
  PushSubscriptionModel, SavedCallModel, WatchModel,
]

/**
 * Borra una cuenta y todo lo que cuelga de ella. No se puede deshacer.
 *
 * Cada paso se puede repetir. El documento sale antes que la cuenta de Firebase y vuelve si Firebase
 * falla: la persona conserva la sesión y repite el pedido. En el orden inverso, un fallo del último
 * paso deja el correo ocupado por un documento sin dueño, y ese correo no puede registrarse nunca más.
 */
export async function deleteAccount(uid: string, auth: Pick<Auth, 'deleteUser'> = adminAuth()): Promise<void> {
  // Primero se cortan los envíos: si el borrado queda por la mitad, nadie recibe otro correo.
  await UserModel.updateOne({ uid }, { $set: { 'notificationPrefs.enabled': false }, $unset: { newsletter: 1 } })
  const account = await UserModel.findOne({ uid }).select('email emailVerified').lean()
  // Sin confirmar, el correo puede ser de otra persona.
  const email = account?.emailVerified ? account.email : undefined

  const hooks = await WebhookSubscriptionModel.find({ userId: uid }).select('_id').lean()
  await WebhookDeliveryModel.deleteMany({ subscriptionId: { $in: hooks.map(hook => String(hook._id)) } })
  await WebhookSubscriptionModel.deleteMany({ userId: uid })
  for (const model of OWNED) await model.deleteMany({ userId: uid })

  // El mensaje del buzón describe un error del sitio. Queda, sin decir de quién era.
  await SiteFeedbackModel.updateMany(
    email ? { $or: [{ userId: uid }, { email }] } : { userId: uid },
    { $unset: { userId: 1, email: 1, userAgent: 1, tech: 1 } },
    { collation: { locale: 'en', strength: 2 } },
  )
  // La campaña a proveedores saltea a quien tiene cuenta. Sin cuenta, ese correo pasaría a recibirla.
  const contact = email && await SupplierContactModel.exists({ $or: [{ primaryEmail: email }, { 'emails.email': email }] })
  if (contact) await suppress(email, 'manual', 'account:delete')

  const removed = await UserModel.findOneAndDelete({ uid }).lean()
  try {
    await auth.deleteUser(uid)
  }
  catch (error) {
    if (sessionEnded(error)) return
    // `$setOnInsert`: si la persona volvió a entrar en el medio, vale el documento nuevo.
    if (removed) await UserModel.collection.updateOne({ uid }, { $setOnInsert: removed }, { upsert: true })
    throw error
  }
  // Una pestaña que recarga mientras Firebase contesta vuelve a crear el documento.
  await UserModel.deleteOne({ uid })
}

/**
 * Suelta un correo que quedó en el documento de una cuenta que Firebase ya no tiene.
 *
 * `users.email` es único: sin esto, la persona crea su cuenta de nuevo y recibe un error para siempre.
 * Pasa si la respuesta de Firebase al borrado se pierde, o si alguien borra la cuenta desde su consola.
 */
export async function releaseEmail(email: string, uid: string, auth: Pick<Auth, 'deleteUser' | 'getUser'> = adminAuth()): Promise<void> {
  const other = await UserModel.findOne({ email, uid: { $ne: uid } }).select('uid').lean()
  if (!other) return
  const alive = await auth.getUser(other.uid).then(() => true, (error: unknown) => {
    if (sessionEnded(error)) return false
    throw error
  })
  if (!alive) await deleteAccount(other.uid, auth)
}
