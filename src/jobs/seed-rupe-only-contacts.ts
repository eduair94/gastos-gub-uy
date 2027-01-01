#!/usr/bin/env tsx
// src/jobs/seed-rupe-only-contacts.ts
//
// Seeds supplier_contacts with RUPE-registered companies that never won an
// award — the "Sin adjudicaciones" tier of the public contact directory (see
// docs/superpowers/specs/2026-07-21-rupe-only-companies-contact-directory-design.md).
// RUPE carries name + fiscal address + estado only (no email/phone/website); the
// seeded row is address-only until the continuous Tier-2 enrichment worker
// here) finds contact details.
//
// El padrón conserva su marca de origen. El directorio comprueba por separado
// si hubo una adjudicación activa desde el alta.
if (!process.env.MONGO_SOCKET_TIMEOUT_MS) {
  process.env.MONGO_SOCKET_TIMEOUT_MS = String(10 * 60 * 1000);
}
import { connectToDatabase, disconnectFromDatabase, mongoose } from "../../shared/connection/database";
import { SupplierContactModel } from "../../shared/models/supplier_contacts";
import { confirmedWinners } from "../../shared/confirmed-winners";
import { accountSuccessfulBulkResult, accountUnorderedBulkError, parseSeedLimit } from "./seed-rupe-only/batch";
import { buildRegistryRow, type RegistryRowSet, type RupeSeedInput } from "./seed-rupe-only/build-row";
import {
  awardedRutSet,
  buildAwardedReconciliation,
  buildRegistryUpsert,
  seedableRupeRut,
} from "./seed-rupe-only/operations";

const flag = (name: string) => process.argv.includes(`--${name}`);
const BULK_BATCH_SIZE = 500;

interface SeedCandidate {
  rut: string;
  row: RegistryRowSet;
}

/** Chunk an array for a bounded `$in` (avoids one huge round-trip). */
function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

export async function seedRupeOnlyContacts() {
  const dryRun = flag("dry-run");
  const onlyActive = flag("only-active");
  const limit = parseSeedLimit(process.argv.slice(2));
  let connected = false;

  try {
    await connectToDatabase();
    connected = true;
    const db = mongoose.connection.db!;

    // TRAMPA: `supplier_patterns` no sirve para esto. No tiene a quien ganó sin un monto publicado,
    // y el 31-12-2026 el directorio decía «sin adjudicaciones» de 733 empresas que sí ganaron.
    console.log("📥 loading awarded-supplier RUT set from releases...");
    const supplierIds = await db.collection("releases").distinct("awards.suppliers.id");
    const awardedRuts = awardedRutSet(supplierIds);
    console.log(`   ${awardedRuts.size} awarded RUTs`);

    // Medí las fichas que el directorio corrige al leer. Cambiar la marca elimina de la
    // vista general a quienes sólo tienen domicilio y los saca de la cola de contactos.
    try {
      let confirmed = 0;
      for (const batch of chunk(await confirmedWinners(supplierIds), 5000)) {
        const reconciliation = buildAwardedReconciliation(batch);
        confirmed += await SupplierContactModel.countDocuments(reconciliation.filter);
      }
      console.log(`Directorio del RUPE: ${confirmed} fichas con adjudicaciones activas.`);
    } catch (error) {
      console.error("Falló el informe de adjudicaciones. Continúa la carga del padrón.", error);
    }

    const rupeFilter: Record<string, unknown> = onlyActive ? { estado: "ACTIVO" } : {};
    const rupeCursor = db.collection("rupe_registry").find(rupeFilter, {
      projection: {
        rut: 1, denominacionSocial: 1, domicilioFiscal: 1, localidad: 1,
        departamento: 1, estado: 1, lat: 1, lng: 1, placeId: 1, geocodeStatus: 1,
      },
    });

    let seen = 0, processed = 0, upserted = 0, matchedExisting = 0, unclassified = 0;
    let skippedAwarded = 0, errors = 0;
    let pending: SeedCandidate[] = [];

    const flushPending = async () => {
      if (!pending.length) return;
      const batch = pending;
      pending = [];
      const ops = batch.map(({ row }) => buildRegistryUpsert(row));

      try {
        const result = await SupplierContactModel.bulkWrite(ops, { ordered: false, throwOnValidationError: true });
        const accounting = accountSuccessfulBulkResult(result, batch.length);
        processed += accounting.processed;
        upserted += accounting.upserted;
        matchedExisting += accounting.matchedExisting;
        unclassified += accounting.unclassified;
      } catch (error) {
        const accounting = accountUnorderedBulkError(error, batch.length);
        if (!accounting) throw error;
        processed += accounting.successful;
        unclassified += accounting.successful;
        errors += accounting.failures.length;
        for (const failure of accounting.failures) {
          console.error(`   ⚠️ rut ${batch[failure.index]!.rut} failed, skipping: ${failure.message}`);
        }
      }
      console.log(`   …${processed} processed: ${upserted} inserted/upserted, ${matchedExisting} matched existing, ${unclassified} unclassified (${seen} scanned, ${errors} error(s))`);
    };

    for await (const doc of rupeCursor as AsyncIterable<RupeSeedInput>) {
      if (processed >= limit) break;
      seen++;
      const rut = seedableRupeRut(doc.rut, awardedRuts);
      if (!rut) { skippedAwarded++; continue; }

      let row: RegistryRowSet;
      try {
        row = buildRegistryRow({ ...doc, rut });
      } catch (e) {
        errors++;
        console.error(`   ⚠️ rut ${doc.rut} failed, skipping:`, e instanceof Error ? e.message : e);
        continue;
      }
      if (dryRun) {
        processed++;
        if (processed <= 10) console.log(`   would seed: ${row.name} (${row.supplierId}) — ${row.address ?? "(sin dirección)"}`);
        continue;
      }
      pending.push({ rut: doc.rut, row });
      const remaining = limit - processed;
      if (pending.length >= Math.min(BULK_BATCH_SIZE, remaining)) await flushPending();
    }
    if (!dryRun) await flushPending();
    const outcome = dryRun
      ? `${processed} would seed`
      : `${processed} processed (${upserted} inserted/upserted, ${matchedExisting} matched existing, ${unclassified} unclassified)`;
    console.log(`✅ scan complete: ${seen} RUPE rows scanned, ${outcome}, ${skippedAwarded} already-awarded (skipped), ${errors} error(s)`);
    if (errors) throw new Error(`RUPE-only contact seeding completed with ${errors} row error(s)`);

    const registryTotal = await SupplierContactModel.countDocuments({ neverAwarded: true });
    console.log(`📊 supplier_contacts rows currently marked neverAwarded: ${registryTotal}`);
  } finally {
    if (connected) await disconnectFromDatabase();
  }
}

if (require.main === module) seedRupeOnlyContacts().catch(e => {
  console.error("❌ seed-rupe-only-contacts failed:", e);
  process.exitCode = 1;
});
