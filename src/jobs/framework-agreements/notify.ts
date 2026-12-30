/**
 * Avisa por correo a quien sigue un convenio marco: vence en 90 o en 30 días, o cambió su vigencia.
 *
 * Un correo por persona. `seen` se guarda después del envío: si el correo falla, sale al día siguiente.
 * Un corte entre los dos pasos repite un correo. Al revés, lo perdería.
 */
import { agreementNotice, agreementSeen } from "../../../shared/framework-agreements";
import type { AgreementNotice, AgreementSeen } from "../../../shared/framework-agreements";
import { AgreementFollowModel } from "../../../shared/models/agreement_follow";
import { FrameworkAgreementModel } from "../../../shared/models/framework_agreement";
import type { IFrameworkAgreement } from "../../../shared/models/framework_agreement";
import { UserModel } from "../../../shared/models/user";
import { renderAgreementEmail } from "../../emails/templates";
import type { Locale } from "../../emails/templates";
import type { Mailer } from "../../services/mailer";
import { appBaseUrl, listUnsubHeaders, unsubscribeUrl } from "../alerts/dispatch";
import { recipientChannels } from "../alerts/recipients";

export interface FollowRow { id: string; userId: string; compraId: string; seen: AgreementSeen }
export interface DueNotice { follow: FollowRow; agreement: IFrameworkAgreement; notice: AgreementNotice }

/** Los avisos que tocan hoy, por persona. */
export function dueNotices(follows: FollowRow[], agreements: IFrameworkAgreement[], now: Date): Map<string, DueNotice[]> {
  const byId = new Map(agreements.map((a) => [a.compraId, a]));
  const due = new Map<string, DueNotice[]>();
  for (const follow of follows) {
    const agreement = byId.get(follow.compraId);
    const notice = agreement && agreementNotice(follow.seen, agreement.validUntil, now);
    if (agreement && notice) due.set(follow.userId, [...(due.get(follow.userId) ?? []), { follow, agreement, notice }]);
  }
  return due;
}

export async function notifyAgreementFollowers(mailer: Mailer, now: Date, log: (message: string) => void): Promise<void> {
  const follows = (await AgreementFollowModel.find().lean())
    .map((f) => ({ id: String(f._id), userId: f.userId, compraId: f.compraId, seen: f.seen }));
  if (!follows.length) return log("avisos: nadie sigue un convenio");

  const agreements = await FrameworkAgreementModel.find({ compraId: { $in: [...new Set(follows.map((f) => f.compraId))] } }).lean();
  const due = dueNotices(follows, agreements, now);
  const channels = await recipientChannels([...due.keys()]);
  const users = await UserModel.find({ uid: { $in: [...due.keys()] } }).lean();

  let sent = 0;
  let failed = 0;
  for (const user of users) {
    if (!channels.get(user.uid)?.includes("email")) continue;
    const items = due.get(user.uid)!;
    const email = renderAgreementEmail({
      items,
      appBaseUrl: appBaseUrl(),
      unsubscribeUrl: unsubscribeUrl(user.unsubscribeToken),
      locale: (user.locale as Locale) ?? "es",
    });
    const result = await mailer.send({ to: user.email, ...email, headers: listUnsubHeaders(user.unsubscribeToken) });
    if (!result.ok) {
      failed++;
      log(`avisos: un correo no salió: ${result.error ?? (result.skipped ? "sin clave de correo" : "sin motivo")}`);
      continue;
    }
    await AgreementFollowModel.bulkWrite(items.map(({ follow, agreement }) => ({
      updateOne: { filter: { _id: follow.id }, update: { $set: { seen: agreementSeen(agreement.validUntil, now) } } },
    })));
    sent++;
  }
  log(`avisos: ${follows.length} seguimientos, ${due.size} personas con novedades, ${sent} correos, ${failed} fallidos`);
}
