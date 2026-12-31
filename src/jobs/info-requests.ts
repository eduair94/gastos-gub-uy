#!/usr/bin/env tsx

/**
 * Pedidos automáticos de información (Ley 18.381) sobre toda compra con un precio sin explicación confirmada.
 *
 * Firma el dueño. Recibe un aviso y tiene 24 horas para cancelar. Después el pedido sale solo, desde
 * su buzón. Los pasos y sus reglas están en `info-requests/run.ts`. La respuesta del organismo se lee sola
 * y sus citas pasan a la anomalía: `info-requests/replies.ts`.
 *
 *   npm run info-requests -- --dry-run          # muestra qué pediría hoy; no escribe ni envía
 *   npm run info-requests -- --test-to-owner    # manda una carta de ejemplo al dueño; no toca la base
 *   npm run info-requests -- --select --send    # lo que corre el cron
 *   npm run info-requests -- --release=<id>     # libera un pedido rebotado, con la dirección actual
 *
 * Sin INFO_REQUESTS_ENABLED=true, `--select` se comporta como `--dry-run` y `--send` no hace nada.
 */
import "../../shared/config"; // carga el .env
import { connectToDatabase, disconnectFromDatabase } from "../../shared/connection/database";
import { createLinkToken } from "../../shared/alerts/link-token";
import { buildAnomalyRequest } from "../../shared/info-request";
import { REQUEST_AUTHORITIES } from "../../shared/info-requests/authorities";
import { ownerLink } from "../../shared/info-requests/owner-link";
import { blockingMail } from "../../shared/info-requests/state";
import { InfoRequestModel } from "../../shared/models/info_request";
import { createMailer } from "../services/mailer";
import { createOwnerMailbox } from "../services/owner-mailbox";
import { createOwnerMailer, ownerIdentityFromEnv, signLetter } from "../services/owner-mailer";
import { appBaseUrl } from "./alerts/dispatch";
import { collectCandidates } from "./info-requests/collect";
import { renderNotice } from "./info-requests/notices";
import { closeStale, type Deps, notifyPending, planToday, releasePatch, retryNotices, selectRequests, sendDue } from "./info-requests/run";
import { reviewOverdue, watchMail } from "./info-requests/overdue";
import { replyReader } from "./info-requests/reader";
import { announceReplies, ingestReplies, publishFindings } from "./info-requests/replies";
import { infoRequestStore } from "./info-requests/store";

/** Más que el plazo con su prórroga: el enlace del aviso sirve hasta el final. */
const LINK_TTL_SEC = 180 * 86_400;
const REQUIRED = [
  "INFO_REQUESTS_OWNER_NAME", "INFO_REQUESTS_OWNER_ID", "INFO_REQUESTS_OWNER_ADDRESS", "INFO_REQUESTS_OWNER_CONTACT",
  "INFO_REQUESTS_SMTP_HOST", "INFO_REQUESTS_SMTP_USER", "INFO_REQUESTS_SMTP_PASS",
  "INFO_REQUESTS_NOTICE_EMAIL", "INFO_REQUESTS_LINK_SECRET", "APP_BASE_URL",
] as const;

const log = (message: string) => console.log(`[info-requests] ${message}`);

function owner() {
  const missing = REQUIRED.filter(name => !process.env[name]?.trim());
  const identity = ownerIdentityFromEnv(process.env);
  const letters = createOwnerMailer(process.env);
  const mailbox = createOwnerMailbox(process.env);
  if (missing.length || !identity || !letters || !mailbox) throw new Error(`falta configurar: ${missing.join(", ")}`);
  return { identity, letters, mailbox, email: process.env.INFO_REQUESTS_NOTICE_EMAIL!, secret: process.env.INFO_REQUESTS_LINK_SECRET! };
}

/** Pregunta al sitio real si acepta un enlace firmado acá. El pedido no existe: sólo prueba la firma. */
async function linksWork(secret: string): Promise<boolean> {
  const probe = encodeURIComponent(createLinkToken("000000000000000000000000:cancel", secret, 300));
  try {
    const res = await fetch(`${appBaseUrl()}/api/info-requests/action?token=${probe}`, { signal: AbortSignal.timeout(15_000) });
    return res.ok && ((await res.json()) as { signed?: boolean }).signed === true;
  }
  catch {
    return false;
  }
}

function realDeps(): Deps {
  const { identity, letters, mailbox, email, secret } = owner();
  const mailer = createMailer();
  return {
    now: () => new Date(),
    authorities: REQUEST_AUTHORITIES,
    identity,
    letters,
    mailbox,
    store: infoRequestStore,
    collect: () => collectCandidates(new Date()),
    linksWork: () => linksWork(secret),
    readReply: replyReader({ ...identity }, process.env),
    async notify(kind, r, reply) {
      const seen = reply?.at ?? blockingMail(r).at(-1)?.at;
      const notice = renderNotice(kind, r, action =>
        `${appBaseUrl()}/pedidos/accion?token=${encodeURIComponent(createLinkToken(ownerLink(r.id, action, seen), secret, LINK_TTL_SEC))}`, reply);
      const result = await mailer.send({ to: email, ...notice });
      if (!result.ok) log(`aviso ${kind} ${r.id} sin entregar: ${(result.error ?? "correo sin configurar").replaceAll(email, "<dueño>")}`);
      return result.ok;
    },
    log,
  };
}

async function dryRun(): Promise<void> {
  const started = Date.now();
  const candidates = await collectCandidates(new Date());
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  log(`${candidates.length} casos pasan el filtro, leídos en ${seconds} s`);
  for (const c of candidates) {
    const authority = REQUEST_AUTHORITIES[c.authorityKey];
    log(`  ${c.purchase.compraId} ${c.purchase.organism} · canal: ${authority?.channel ?? "sin verificar"} · exceso $ ${Math.round(c.purchase.excessUyu)}`);
  }
  const plan = await planToday({ now: () => new Date(), authorities: REQUEST_AUTHORITIES, store: infoRequestStore, collect: () => Promise.resolve(candidates) });
  for (const r of plan) log(`pediría a ${r.authorityName}:\n${r.title}\n\n${r.body}\n`);
}

async function testToOwner(): Promise<void> {
  const { identity, letters, mailbox, email, secret } = owner();
  const letter = buildAnomalyRequest("Organismo de prueba", [{
    compraId: "0000000", releaseId: "prueba", organism: "Unidad de prueba", suppliers: ["PROVEEDOR DE PRUEBA"],
    officialUrl: "https://www.comprasestatales.gub.uy/", excessUyu: 0,
    items: [{ anomalyId: "prueba", description: "ARTÍCULO DE PRUEBA", unitPrice: 100, currency: "UYU" }],
  }]);
  const since = new Date();
  const messageId = `<prueba-${Date.now()}@conlatuya.checkleaked.cc>`;
  const result = await letters.send({
    to: email, subject: `[PRUEBA] ${letter.title}`, text: signLetter(letter.body, identity),
    messageId,
  });
  log(`prueba al dueño: ${result.outcome}${"code" in result ? ` (${result.code})` : ""}`);
  const links = await linksWork(secret);
  log(`enlaces de cancelar y responder: ${links ? "andan" : "NO andan; poné el mismo INFO_REQUESTS_LINK_SECRET en .env y app/.env, y revisá APP_BASE_URL"}`);
  // La misma lectura que hace el job: la carta en «Todos» y cada búsqueda en las tres carpetas.
  // Gmail tarda unos segundos en mostrar la carta.
  let seen = false;
  for (let i = 0; i < 6 && !seen; i++) {
    if (i) await new Promise(resolve => setTimeout(resolve, 5_000));
    seen = (await mailbox.findReply({ messageId, address: email, authority: "Organismo de prueba", compraIds: ["0000000"] }, since)).state === "read";
  }
  log(`lectura del buzón: ${seen ? "encuentra la carta y busca respuestas" : "NO anda; sin eso, cada vencido lo decide el dueño"}`);
  if (result.outcome !== "sent" || !links || !seen) process.exitCode = 1;
}

async function release(id: string): Promise<void> {
  const request = await InfoRequestModel.findOne({ _id: id, status: "failed" }).lean();
  const address = request && REQUEST_AUTHORITIES[request.authorityKey]?.address;
  if (!address) throw new Error("no hay un pedido rebotado con ese id, o el organismo no tiene dirección");
  await infoRequestStore.update(id, "failed", releasePatch(address));
  log(`pedido ${id} liberado: se avisa otra vez en la próxima corrida`);
}

/** Un paso que falla no frena a los demás. La corrida termina con error igual. */
async function runSteps(steps: ((d: Deps) => Promise<number>)[]): Promise<void> {
  const deps = realDeps();
  const errors: string[] = [];
  for (const step of steps) {
    try {
      await step(deps);
    }
    catch (err) {
      errors.push(`${step.name}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  if (errors.length) throw new Error(errors.join(" | "));
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const enabled = process.env.INFO_REQUESTS_ENABLED === "true";
  const has = (flag: string) => args.includes(flag);
  const releaseId = args.find(a => a.startsWith("--release="))?.slice("--release=".length);

  if (has("--test-to-owner")) return await testToOwner();
  if (!enabled && !has("--dry-run") && !has("--select") && !releaseId) {
    log("apagado (INFO_REQUESTS_ENABLED): no hace nada");
    return;
  }

  await connectToDatabase();
  if (releaseId) return await release(releaseId);
  if (!enabled || has("--dry-run")) return await dryRun();
  await runSteps([
    closeStale,
    ...(has("--send") ? [retryNotices] : []),
    // Las respuestas se leen antes de elegir y de reclamar: cambian el estado de los pedidos.
    ...(has("--select") ? [ingestReplies] : []),
    ...(has("--send") ? [announceReplies, publishFindings] : []),
    ...(has("--select") ? [selectRequests, watchMail] : []),
    ...(has("--send") ? [notifyPending, sendDue, reviewOverdue] : []),
  ]);
}

main()
  .catch((err) => {
    console.error(`[info-requests] ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectFromDatabase().catch(() => {});
    process.exit();
  });
