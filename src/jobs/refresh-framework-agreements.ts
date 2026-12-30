#!/usr/bin/env tsx
/**
 * Los convenios marco vigentes y su vencimiento. Corre todos los días.
 *
 * Lee la lista de adjudicaciones de Compras Estatales y la ficha de cada una. Son unas 60 páginas.
 * Guarda las que tienen fecha de vigencia y avisa a quien las sigue.
 *
 * Una ficha que no se pudo leer conserva sus datos anteriores. Si fallan más de MAX_FAILED, el job falla.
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
import { createSiteReader } from "./lib/comprasestatales-reader";

const MAX_PAGES = 30;
const MAX_FAILED = 3;

const log = (message: string): void => console.log(`[framework-agreements] ${message}`);

async function readAgreements(now: Date): Promise<IFrameworkAgreement[]> {
  const read = createSiteReader({ timeoutMs: 25_000 });
  const readPage = async (url: string): Promise<string> => {
    const file = (await read(url)).body ?? (await read(url)).body;
    if (!file) throw new Error(`no se pudo leer ${url}`);
    return file.toString("utf8");
  };

  const compraIds = new Set<string>();
  let total = Infinity;
  for (let page = 1; page <= MAX_PAGES && compraIds.size < total; page++) {
    const list = parseAgreementList(await readPage(agreementListUrl(page)));
    total = list.total;
    const before = compraIds.size;
    list.compraIds.forEach((id) => compraIds.add(id));
    if (compraIds.size === before) break;
  }
  if (!compraIds.size || compraIds.size < total) throw new Error(`la lista dice ${total} convenios y se leyeron ${compraIds.size}`);

  const agreements: IFrameworkAgreement[] = [];
  const failed: string[] = [];
  for (const compraId of compraIds) {
    try {
      const agreement = parseAgreement(await readPage(agreementUrl(compraId)), compraId, now);
      if (agreement) agreements.push(agreement);
    } catch (error) {
      failed.push(error instanceof Error ? error.message : String(error));
    }
  }
  failed.forEach((message) => log(`sin leer: ${message}`));
  if (failed.length > MAX_FAILED || !agreements.length) throw new Error(`${failed.length} fichas sin leer de ${compraIds.size}`);
  log(`${compraIds.size} adjudicaciones, ${agreements.length} con vigencia, ${failed.length} sin leer`);
  return agreements;
}

async function main(): Promise<void> {
  const now = new Date();
  const agreements = await readAgreements(now);
  if (process.argv.includes("--dry-run")) {
    for (const a of agreements) log(`${a.validUntil.toISOString().slice(0, 10)} ${a.number} ${a.buyer} · ${a.object} · ${a.extensions.length} prórrogas · ${a.participants} oferentes`);
    return;
  }
  await connectToDatabase();
  try {
    await FrameworkAgreementModel.bulkWrite(agreements.map((agreement) => ({
      updateOne: { filter: { compraId: agreement.compraId }, update: { $set: agreement }, upsert: true },
    })), { ordered: false });
    await notifyAgreementFollowers(createMailer(), now, log);
  } finally {
    await disconnectFromDatabase().catch(() => {});
  }
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error("[framework-agreements] failed:", error);
    process.exit(1);
  });
