/**
 * Quién recibe un aviso y por qué canales.
 *
 * Un canal cuenta si la persona lo eligió y si además hay con qué entregarlo: correo confirmado,
 * un aparato suscripto o un chat de Telegram vinculado.
 */
import { PushSubscriptionModel } from "../../../shared/models/push_subscription";
import { UserModel } from "../../../shared/models/user";
import { resolveChannels } from "../../../shared/alerts/channels";
import type { NotificationChannel } from "../../../shared/types/monitor";

const CHANNELS: NotificationChannel[] = ["inapp", "email", "push", "telegram"];

/** Los canales de cada persona. Falta quien cerró su cuenta, apagó los avisos o no tiene ningún canal. */
export async function recipientChannels(userIds: string[]): Promise<Map<string, NotificationChannel[]>> {
  const [users, pushUserIds] = await Promise.all([
    UserModel.find({ uid: { $in: userIds }, status: "active", "notificationPrefs.enabled": true }).lean(),
    PushSubscriptionModel.distinct("userId", { userId: { $in: userIds }, active: true }),
  ]);
  const withDevice = new Set(pushUserIds);
  const result = new Map<string, NotificationChannel[]>();
  for (const user of users) {
    const prefs = resolveChannels(user);
    const connected: Record<NotificationChannel, boolean> = {
      inapp: true,
      email: Boolean(user.emailVerified),
      push: withDevice.has(user.uid),
      telegram: Boolean(user.telegram?.active),
    };
    const channels = CHANNELS.filter((channel) => prefs[channel] && connected[channel]);
    if (channels.length) result.set(user.uid, channels);
  }
  return result;
}

/** El aviso de la bandeja nace entregado. Los demás esperan a su despachador. */
export function deliveryState(channel: NotificationChannel, now: Date) {
  return channel === "inapp"
    ? { channel, attempts: 0, status: "sent" as const, sentAt: now }
    : { channel, attempts: 0, status: "pending" as const };
}
