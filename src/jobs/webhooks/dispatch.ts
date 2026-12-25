import { WebhookDeliveryModel, WEBHOOK_MAX_ATTEMPTS } from "../../../shared/models/webhook_delivery";
import { WebhookSubscriptionModel } from "../../../shared/models/webhook_subscription";
import { postToPublicUrl } from "../../../shared/net/public-host";
import { afterFailure, WEBHOOK_HEALTHY } from "../../../shared/webhooks/health";
import { signPayload } from "../../../shared/webhooks/sign";
import type { IWebhookSubscription } from "../../../shared/types/monitor";

const BATCH = Number(process.env.WEBHOOK_DISPATCH_BATCH || 100);
const REQUEST_TIMEOUT_MS = 10_000;

function backoffMs(attempts: number): number {
  // 2^attempts minutes, capped at 60 min.
  return Math.min(2 ** attempts, 60) * 60_000;
}

export async function dispatchWebhookDeliveries(now: Date = new Date()): Promise<{ sent: number; failed: number }> {
  const due = await WebhookDeliveryModel.find({
    status: "pending",
    $or: [{ nextAttemptAt: { $exists: false } }, { nextAttemptAt: null }, { nextAttemptAt: { $lte: now } }],
  })
    // La más vieja sin probar va primero. Por fecha sola, una entrega que el destino rechaza siempre
    // volvía a encabezar la cola y demoraba horas a las demás.
    .sort({ attempts: 1, createdAt: 1 })
    .limit(BATCH)
    .lean();

  if (!due.length) return { sent: 0, failed: 0 };

  const subCache = new Map<string, IWebhookSubscription | null>();
  async function getSub(id: string): Promise<IWebhookSubscription | null> {
    if (subCache.has(id)) return subCache.get(id)!;
    const s = (await WebhookSubscriptionModel.findById(id).lean()) as unknown as IWebhookSubscription | null;
    subCache.set(id, s);
    return s;
  }

  // Un destino que falló no se vuelve a probar en la misma corrida: sus otras entregas esperan con él.
  const down = new Set<string>();
  let sent = 0;
  let failed = 0;

  for (const d of due) {
    if (down.has(String(d.subscriptionId))) continue;
    const sub = await getSub(String(d.subscriptionId));
    if (!sub || !sub.active) {
      // Subscription gone or disabled — the delivery can never succeed.
      await WebhookDeliveryModel.updateOne({ _id: d._id }, { $set: { status: "failed", lastError: sub ? "subscription inactive" : "subscription deleted" } });
      failed++;
      continue;
    }

    const body = JSON.stringify(d.payload);
    const signature = signPayload(sub.secret, body);
    const headers = {
      "content-type": "application/json",
      "x-gastosgub-event": String(d.event),
      "x-gastosgub-delivery": String(d._id),
      "x-gastosgub-signature": signature,
      "x-gastosgub-timestamp": now.toISOString(),
    };

    let ok = false;
    let errMsg = "";
    try {
      const r = await postToPublicUrl(sub.url, body, headers, REQUEST_TIMEOUT_MS);
      ok = r.ok;
      if (!ok) errMsg = `HTTP ${r.status}`;
    } catch (e: any) {
      errMsg = e instanceof Error ? e.message : String(e);
    }

    if (ok) {
      await WebhookDeliveryModel.updateOne({ _id: d._id }, { $set: { status: "sent", sentAt: now } });
      await WebhookSubscriptionModel.updateOne({ _id: sub._id }, { ...WEBHOOK_HEALTHY, $set: { ...WEBHOOK_HEALTHY.$set, lastDeliveryAt: now } });
      // La próxima falla de esta corrida se cuenta desde cero, no desde lo leído al empezar.
      Object.assign(sub, { failureCount: 0, failingSince: undefined });
      sent++;
    } else {
      const attempts = (d.attempts || 0) + 1;
      const isFinal = attempts >= WEBHOOK_MAX_ATTEMPTS;
      const nextAttemptAt = new Date(now.getTime() + backoffMs(attempts));
      await WebhookDeliveryModel.updateOne(
        { _id: d._id },
        {
          $set: {
            status: isFinal ? "failed" : "pending",
            attempts,
            lastError: errMsg.slice(0, 500),
            nextAttemptAt: isFinal ? null : nextAttemptAt,
          },
        }
      );
      await WebhookSubscriptionModel.updateOne({ _id: sub._id }, { $set: { ...afterFailure(sub, now), lastDeliveryAt: now } });
      // Las demás se corren sin gastar un intento. Si quedaran vencidas, taparían la cola de los otros.
      await WebhookDeliveryModel.updateMany(
        { subscriptionId: d.subscriptionId, status: "pending", _id: { $ne: d._id }, $or: [{ nextAttemptAt: null }, { nextAttemptAt: { $lt: nextAttemptAt } }] },
        { $set: { nextAttemptAt } }
      );
      down.add(String(d.subscriptionId));
      if (isFinal) failed++;
    }
  }

  return { sent, failed };
}
