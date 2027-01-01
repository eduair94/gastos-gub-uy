/**
 * Asienta los aportes que nadie vino a confirmar: quien aprobó en PayPal y cerró la pestaña, y el
 * aviso de Mercado Pago que no llegó.
 *
 * PayPal anula a las 3 horas una orden aprobada sin cobrar. Por eso corre cada 15 minutos.
 * Sin credenciales termina sin abrir la base.
 *
 * Run:  npx tsx src/jobs/settle-donations.ts
 */
import { feedbackDestination } from "../../app/server/utils/site-feedback";
import { connectToDatabase, disconnectFromDatabase } from "../../shared/connection/database";
import { isSettleDue, SETTLE_WINDOW_MS } from "../../shared/donations/donation";
import { createDonationClients } from "../../shared/donations/providers";
import { donationEmail, settleDonation } from "../../shared/donations/settle";
import { donationStore } from "../../shared/donations/store";
import { DonationModel } from "../../shared/models/donation";
import { createMailer } from "../services/mailer";
import { appBaseUrl } from "./alerts/dispatch";

const MAX_PER_RUN = 200;

async function main(): Promise<void> {
  const log = (m: string) => console.log(`[settle-donations] ${m}`);
  const clients = createDonationClients();
  if (!clients.mercadopago && !clients.paypal) return log("sin credenciales de pago: nada que hacer");

  await connectToDatabase();
  const now = new Date();
  const candidates = await DonationModel.find({
    status: { $in: ["open", "pending", "rejected"] },
    createdAt: { $gte: new Date(now.getTime() - SETTLE_WINDOW_MS) },
  }).sort({ createdAt: -1 }).limit(5000).lean();
  const due = candidates.filter(d => clients[d.provider] && isSettleDue(d, now)).slice(0, MAX_PER_RUN);

  const mailer = createMailer();
  let changed = 0;
  let failed = 0;
  for (const donation of due) {
    try {
      const status = await settleDonation(donation, {
        clients,
        store: donationStore,
        async onPaid(order, payment) {
          const sent = await mailer.send({ to: feedbackDestination(), ...donationEmail(order, payment, appBaseUrl()) });
          if (!sent.ok) throw new Error(sent.error ?? "correo sin enviar");
        },
      });
      if (status !== donation.status) changed++;
    } catch (error) {
      failed++;
      console.error(`[settle-donations] ${donation._id}:`, error instanceof Error ? error.message : error);
    }
  }
  log(`${due.length} revisados, ${changed} cambiaron, ${failed} sin respuesta`);
  // Una caída del proveedor se ve como una corrida fallida. Un aporte suelto se reintenta solo.
  if (due.length && failed === due.length) process.exitCode = 1;
}

main()
  .catch((error) => {
    console.error("[settle-donations] failed:", error);
    process.exitCode = 1;
  })
  .finally(() => disconnectFromDatabase().catch(() => {}));
