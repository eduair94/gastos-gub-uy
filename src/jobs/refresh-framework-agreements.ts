#!/usr/bin/env tsx
/**
 * Los convenios marco vigentes y su vencimiento. Corre todos los días.
 *
 * Lee la lista de adjudicaciones de Compras Estatales y la ficha de cada una. Son unas 60 páginas.
 * Guarda las que tienen fecha de vigencia y avisa a quien las sigue.
 *
 * Una ficha que no se pudo leer conserva sus datos anteriores. Un convenio que quedó sin efecto se borra.
 * Si el sitio no contesta, los avisos salen igual con las fechas guardadas y el job termina en error.
 *
 * Uso:
 *   npm run refresh-framework-agreements
 *   npm run refresh-framework-agreements -- --dry-run   # no usa la base ni manda correos
 */
import { connectToDatabase, disconnectFromDatabase } from "../../shared/connection/database";
import { FrameworkAgreementModel } from "../../shared/models/framework_agreement";
import type { IFrameworkAgreement } from "../../shared/models/framework_agreement";
import { createMailer } from "../services/mailer";
import { notifyAgreementFollowers } from "./framework-agreements/notify";
import { agreementListUrl, agreementUrl, parseAgreement, parseAgreementList } from "./framework-agreements/parse";
import { createSiteReader, readPage } from "./lib/comprasestatales-reader";

const MAX_PAGES = 30;
const MAX_FAILED = 3;

const log = (message: string): void => console.log(`[framework-agreements] ${message}`);

interface Reading {
  agreements: IFrameworkAgreement[];
  /** Las fichas que no se pudieron leer: conservan sus datos anteriores. */
  unread: string[];
}

async function readAgreements(now: Date): Promise<Reading> {
  const read = createSiteReader({ timeoutMs: 25_000 });

  const compraIds = new Set<string>();
  let total = Infinity;
  for (let page = 1; page <= MAX_PAGES && compraIds.size < total; page++) {
    const list = parseAgreementList(await readPage(read, agreementListUrl(page)));
    total = list.total;
    const before = compraIds.size;
    list.compraIds.forEach((id) => compraIds.add(id));
    if (compraIds.size === before) break;
  }
  if (!compraIds.size || compraIds.size < total) throw new Error(`la lista dice ${total} convenios y se leyeron ${compraIds.size}`);

  const agreements: IFrameworkAgreement[] = [];
  const unread: string[] = [];
  for (const compraId of compraIds) {
    try {
      const agreement = parseAgreement(await readPage(read, agreementUrl(compraId)), compraId, now);
      if (agreement) agreements.push(agreement);
    } catch (error) {
      unread.push(compraId);
      log(`sin leer: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (unread.length > MAX_FAILED || !agreements.length) throw new Error(`${unread.length} fichas sin leer de ${compraIds.size}`);
  log(`${compraIds.size} adjudicaciones, ${agreements.length} con vigencia, ${unread.length} sin leer`);
  return { agreements, unread };
}

async function main(): Promise<void> {
  const now = new Date();
  if (process.argv.includes("--dry-run")) {
    for (const a of (await readAgreements(now)).agreements) log(`${a.validUntil.toISOString().slice(0, 10)} ${a.number} ${a.buyer} · ${a.object} · ${a.extensions.length} prórrogas · ${a.participants} oferentes`);
    return;
  }
  const reading = await readAgreements(now).catch((error: unknown) => ({ error }));
  await connectToDatabase();
  try {
    if ("agreements" in reading) {
      await FrameworkAgreementModel.bulkWrite(reading.agreements.map((agreement) => ({
        updateOne: { filter: { compraId: agreement.compraId }, update: { $set: agreement }, upsert: true },
      })), { ordered: false });
      const current = [...reading.agreements.map((a) => a.compraId), ...reading.unread];
      const { deletedCount } = await FrameworkAgreementModel.deleteMany({ compraId: { $nin: current } });
      if (deletedCount) log(`${deletedCount} convenios quedaron sin efecto y se borraron`);
    }
    await notifyAgreementFollowers(createMailer(), now, log);
  } finally {
    await disconnectFromDatabase().catch(() => {});
  }
  if ("error" in reading) throw reading.error;
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error("[framework-agreements] failed:", error);
    process.exit(1);
  });
