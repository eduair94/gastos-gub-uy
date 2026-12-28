#!/usr/bin/env tsx
/**
 * Aparta de cada ficha de proveedor el contacto que es de otra empresa.
 *
 *   npx tsx src/jobs/clean-foreign-contacts.ts --dry-run
 *
 * La regla vive en enrich/ownership.ts. Lo apartado queda en `foreignContact`, sin publicar. Cada
 * corrida decide de nuevo sobre lo publicado y lo apartado, así que repetirla no cambia nada y una
 * regla mejor devuelve el dato. Sólo escribe las fichas que cambian. También arregla los correos y
 * teléfonos que se guardaron con texto pegado, y borra las fechas leídas como teléfono (enrich/tidy.ts).
 */
import { connectToDatabase, disconnectFromDatabase } from "../../shared/connection/database";
import { SupplierContactModel } from "../../shared/models/supplier_contacts";
import { ContactSharing, resplitContact } from "./enrich/ownership";
import type { ContactFields, ForeignContact } from "./enrich/ownership";
import { tidyContact } from "./enrich/tidy";

const FIELDS = [
  "website", "websiteSource", "emails", "primaryEmail", "phones", "phone", "phoneSource", "websitePhone",
  "websiteAddress", "contactFormUrl", "socialLinks", "mapsUrl", "hours", "foreignContact",
] as const;

type Row = ContactFields & { _id: unknown; updatedAt?: Date; status: string; primaryEmail: string | null; foreignContact?: ForeignContact[] | null };

/** La ficha con sus correos y teléfonos ya limpios. Lo apartado también: se compara con lo publicado. */
const tidied = (row: Row): Row => ({
  ...row, ...tidyContact(row), foreignContact: row.foreignContact?.map(b => ({ ...b, ...tidyContact(b) })) ?? null,
});

/** Una lista vacía y un campo ausente dicen lo mismo. */
const flat = (value: unknown): string => Array.isArray(value) && !value.length ? "null" : JSON.stringify(value ?? null);

export async function cleanForeignContacts(dryRun = false) {
  const rows = await SupplierContactModel.find(
    { $or: [
      { website: { $ne: null } }, { "emails.0": { $exists: true } }, { "phones.0": { $exists: true } },
      { foreignContact: { $ne: null } },
    ] },
    Object.fromEntries(["name", "rut", "status", "updatedAt", ...FIELDS].map(f => [f, 1])),
  ).lean<Row[]>();

  const sharing = new ContactSharing(rows.map(tidied));
  const count = { fichas: rows.length, cambian: 0, escritas: 0, sitios: 0, correos: 0, telefonos: 0, sinContacto: 0 };
  let batch: Parameters<typeof SupplierContactModel.bulkWrite>[0] = [];
  const flush = async (): Promise<void> => {
    // `timestamps: false`: la fecha de la ficha dice cuándo se buscó el dato, no cuándo se limpió.
    if (batch.length && !dryRun) count.escritas += (await SupplierContactModel.bulkWrite(batch, { ordered: false, timestamps: false })).matchedCount;
    batch = [];
  };

  for (const row of rows) {
    const clean = tidied(row);
    const { own, foreign } = resplitContact(clean, clean.foreignContact ?? [], sharing);
    if (foreign.some(b => b.website)) count.sitios++;
    count.correos += foreign.reduce((n, b) => n + b.emails.length, 0);
    count.telefonos += foreign.reduce((n, b) => n + b.phones.length, 0);
    const next: Record<string, unknown> = { ...own, foreignContact: foreign.length ? foreign : null };
    const now = row as unknown as Record<string, unknown>;
    const changed = FIELDS.filter(f => flat(next[f]) !== flat(now[f]));
    if (!changed.length) continue;
    count.cambian++;
    const set = Object.fromEntries(changed.map(f => [f, next[f] ?? null]));
    const reachable = own.emails.length || own.phones.length || own.website || own.phone || own.websitePhone
      || own.websiteAddress || own.contactFormUrl || own.socialLinks.length;
    if (!reachable && row.status === "enriched") {
      set.status = "no_contact";
      count.sinContacto++;
    } else if (reachable && row.status === "no_contact") set.status = "enriched";
    // Los dos buscadores de contactos escriben todo el día. Si la ficha cambió desde la lectura, queda para mañana.
    batch.push({ updateOne: { filter: { _id: row._id, updatedAt: row.updatedAt }, update: { $set: set } } } as never);
    if (batch.length >= 500) await flush();
  }
  await flush();
  return count;
}

async function main(): Promise<void> {
  const dryRun = process.argv.includes("--dry-run");
  await connectToDatabase();
  console.log(`${dryRun ? "[dry-run] " : ""}contactos ajenos: ${JSON.stringify(await cleanForeignContacts(dryRun))}`);
  await disconnectFromDatabase();
}

if (require.main === module) {
  main().catch((error) => {
    console.error("clean-foreign-contacts:", error);
    process.exit(1);
  });
}
