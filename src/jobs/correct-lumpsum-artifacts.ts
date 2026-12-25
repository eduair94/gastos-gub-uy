#!/usr/bin/env tsx

/**
 * Correct releases whose stored total was inflated by multiplying a contract LUMP
 * SUM by a quantity (see src/jobs/lib/lumpsum-candidates.ts for the worked case).
 *
 * For each structural candidate we read the real "Monto Total de la Compra" off the
 * government page and, only when it is smaller by a wide margin, rewrite `amount`
 * from that verified figure — converted at the BCU rate of the release's OWN month
 * via shared/utils/real-value.ts, never today's.
 *
 * The raw `awards[].items[]` are left untouched: they faithfully mirror the feed,
 * and the UI badge explains why the line figures overstate the header total.
 *
 * Anything uncertain is SKIPPED and logged. Nothing is ever estimated.
 *
 * LA RESOLUCIÓN FIRMADA
 *
 * La ficha multiplica igual que el feed, así que a veces repite el error. Cuando la ficha coincide con
 * el feed, el job lee la resolución adjunta (la de reiteración y después la de adjudicación). Si el
 * documento dice un total cien veces menor, vale el documento. La regla está en lib/stated-total.ts.
 * Los escaneos que nadie más que una persona puede leer están en lib/hand-read-totals.ts, y van primero.
 *
 * INCREMENTAL
 *
 * Each comparison is remembered in `official_total_checks`. A page already read is
 * not requested again unless the feed changes the total. The cronserver runs this
 * job before every analytics rebuild with `--limit`, so a full first pass takes a
 * few runs and a normal run reads only the new purchases.
 *
 * --force
 *
 * `--release=<id>` alone still respects an existing `verifiedOverride` (skipped,
 * counted under `already done`) — routine re-syncs must never be able to silently
 * restore the inflated figure. `--force` (only accepted together with
 * `--release=<id>`; a blanket forced run over the whole pool is refused) bypasses
 * that skip so a single, explicitly named release can be re-verified — e.g. after
 * reconcile-award-amendments.ts reports it deliberately left an overridden release
 * alone because a new amendment arrived for it. When re-forcing, this job restores
 * the PRE-correction shape (this job only ever rewrites `amount`, never `awards`)
 * before re-running `isLumpsumSuspect()`, and carries the ORIGINAL
 * previousPrimaryAmount/previousComputedTotal forward from the existing override
 * into the replacement one — so the audit trail keeps pointing at the figure we
 * first replaced, never at our own previous correction.
 *
 * Usage:
 *   npx tsx src/jobs/correct-lumpsum-artifacts.ts                    # dry run
 *   npx tsx src/jobs/correct-lumpsum-artifacts.ts --commit
 *   npx tsx src/jobs/correct-lumpsum-artifacts.ts --release=adjudicacion-53193 --commit
 *   npx tsx src/jobs/correct-lumpsum-artifacts.ts --release=adjudicacion-53193 --force --commit
 *   npx tsx src/jobs/correct-lumpsum-artifacts.ts --limit=50
 */

import { connectToDatabase, disconnectFromDatabase } from "../../shared/connection/database";
import { ExchangeRateModel, OfficialTotalCheckModel, ReleaseModel } from "../../shared/models";
import { monthKey, toNominalUyu, type RateTable } from "../../shared/utils/real-value";
import { hasVerifiedOverride, type VerifiedOverride } from "../../shared/utils/verified-override";
import {
  detalleUrl,
  fetchOfficialPage,
  idCompraFromOcid,
} from "./lib/comprasestatales-total";
import {
  candidateMatchStage,
  isArtifactConfirmed,
  hasFillerQuantity,
  isLumpsumSuspect,
  LUMPSUM_DEFAULTS,
  needsCheck,
  needsPage,
  resolutionUrls,
  storedTotal,
  type OfficialTotalCheck,
} from "./lib/lumpsum-candidates";
import { createSiteReader } from "./lib/comprasestatales-reader";
import { HAND_READ_IDS, handReadTotal } from "./lib/hand-read-totals";
import { loadChecks, readStatedTotal } from "./lib/stated-resolution";
import { STATED_RATIO_MIN } from "./lib/stated-total";

const DELAY_MS = 1200;
/** El sitio oficial está caído: seguir sólo demora la analítica que espera detrás. */
const MAX_FAILURES_IN_A_ROW = 5;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function arg(name: string): string | null {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : null;
}

/**
 * Usage errors (bad/missing CLI flags) exit non-zero with a clean one-line
 * message — never a thrown Error, which the top-level `.catch()` would print
 * with a 10-line stack trace that has nothing to do with the actual mistake
 * (a typo'd flag). Always called before `connectToDatabase()`.
 */
function usageError(message: string): never {
  console.error(`❌ Usage error: ${message}`);
  process.exit(1);
}

/** Same shape app/server/utils/rates.ts builds, loaded once for the run. */
async function loadRateTable(): Promise<RateTable> {
  const rows = await ExchangeRateModel.find({}, { month: 1, usd: 1, eur: 1, ui: 1 }).lean();
  const byMonth: RateTable["byMonth"] = {};
  let latestUi: number | null = null;
  let latestUiMonth = "";
  for (const r of rows as Array<{ month: string; usd?: number; eur?: number; ui?: number }>) {
    // exactOptionalPropertyTypes: MonthRate's fields are optional (not `| undefined`),
    // so only set a key when the value is an actual number — never assign `undefined`.
    const rate: RateTable["byMonth"][string] = {};
    if (typeof r.usd === "number") rate.usd = r.usd;
    if (typeof r.eur === "number") rate.eur = r.eur;
    if (typeof r.ui === "number") rate.ui = r.ui;
    byMonth[r.month] = rate;
    if (typeof r.ui === "number" && r.ui > 0 && r.month > latestUiMonth) {
      latestUiMonth = r.month;
      latestUi = r.ui;
    }
  }
  return { byMonth, latestUi };
}

/**
 * For a --force re-check of an already-overridden release: strip the override
 * and restore the PRE-correction `primaryAmount` (recorded on the override itself)
 * before handing the document to `isLumpsumSuspect()`. This job only ever rewrites
 * `amount` — `awards` is untouched — so without this restoration the structural
 * check would always fail on a re-run: the correction already shrank
 * `primaryAmount` below the suspect floor, and `isLumpsumSuspect()` unconditionally
 * rejects any document still carrying an override.
 */
function pristineForSuspectCheck(release: any, existingOverride: VerifiedOverride): any {
  if (!release?.amount) return release;
  const { verifiedOverride: _corrected, ...restAmount } = release.amount;
  return { ...release, amount: { ...restAmount, primaryAmount: existingOverride.previousPrimaryAmount } };
}

/** Por qué `isLumpsumSuspect()` rechazó el release. Sólo para el log: no decide nada. */
function describeNotSuspectReason(release: any): string {
  const primary = release?.amount?.primaryAmount;
  if (!Array.isArray(release?.tag) || !release.tag.includes("award")) {
    return `tag is ${JSON.stringify(release?.tag ?? null)}, not an "award" release`;
  }
  if (typeof primary !== "number" || !Number.isFinite(primary)) return "no numeric primaryAmount";
  if (primary < LUMPSUM_DEFAULTS.suspectMinUyu) {
    return `primaryAmount ${Math.round(primary).toLocaleString()} UYU is below the ${LUMPSUM_DEFAULTS.suspectMinUyu.toLocaleString()} floor`;
  }
  return "its stored total mixes currencies, so one official total cannot replace it";
}

/**
 * The month whose BCU rate `toNominalUyu()` (shared/utils/real-value.ts)
 * ACTUALLY applied — mirrors that module's private `rateForMonth()` fallback
 * (nearest earlier month present in the table) so `verifiedOverride.rateMonth`
 * always records the month whose rate was truly used, never just the
 * release's own month. The rate table has zero gaps today (2000-01..2026-07),
 * so this is currently always `=== month`, but the field is public-facing and
 * must stay correct the day a gap exists. Only called after `toNominalUyu()`
 * has already returned non-null for the same (month, table), so a `null`
 * result here would mean the two disagree — treated as a fresh "no rate" case
 * rather than trusted.
 */
function effectiveRateMonth(table: RateTable, month: string): string | null {
  if (table.byMonth[month]) return month;
  const months = Object.keys(table.byMonth).filter((m) => m <= month).sort();
  const prev = months[months.length - 1];
  return prev ?? null;
}

async function main(): Promise<void> {
  const commit = process.argv.includes("--commit");
  const force = process.argv.includes("--force");

  // An explicitly-passed-but-empty --release= (e.g. `--release=$ID` with an
  // unset shell variable) must NEVER fall through to
  // `only ? { id: only } : candidateMatchStage()` below — that ternary treats
  // "" the same as "not passed" and silently turns one intended release into
  // a ~141-release pool-wide run. Reject before touching the DB.
  const releaseArg = arg("release");
  if (releaseArg === "") {
    usageError(
      "--release= was given an empty value. Pass an id (--release=adjudicacion-53193) " +
        'or omit the flag entirely for a pool-wide run — an empty value must never be treated as "no filter".',
    );
  }
  const only = releaseArg;

  // A non-numeric --limit= (e.g. --limit=abc -> NaN) must not silently disable
  // the limit — the same "typo turns into a bigger run than intended" failure
  // mode as the --release= case above (`if (limit > 0)` below would just skip
  // applying any cap).
  const limitArg = arg("limit");
  let limit = 0;
  if (limitArg !== null) {
    const parsed = Number(limitArg);
    if (limitArg === "" || !Number.isFinite(parsed)) {
      usageError(`--limit=${limitArg} is not a valid number.`);
    }
    limit = parsed;
  }

  // A blanket forced run would let a routine re-sync silently restore the
  // inflated figure across the whole pool — the exact failure mode
  // verifiedOverride exists to prevent. --force is only meaningful pointed at
  // one release an operator has decided, by hand, needs re-verifying.
  if (force && !only) {
    usageError(
      "--force requires --release=<id> — refusing a blanket forced re-run over the whole candidate pool. " +
        "Target the specific release you want to re-verify, e.g. --release=adjudicacion-53193 --force.",
    );
  }

  console.log(`🧾 Correcting lump-sum total artifacts${commit ? "" : "  (DRY RUN)"}`);
  await connectToDatabase();

  const filter: Record<string, unknown> = only ? { id: only } : {
    // Un total leído a mano se aplica aunque la compra esté bajo el piso.
    $or: [candidateMatchStage(), { id: { $in: HAND_READ_IDS }, "amount.verifiedOverride": { $exists: false } }],
  };
  const pool = (await ReleaseModel
    .find(filter, { id: 1, ocid: 1, date: 1, tag: 1, amount: 1, "awards.documents": 1, "awards.suppliers.id": 1, "awards.items.unit.value.amount": 1, "awards.items.quantity": 1 })
    .sort({ "amount.primaryAmount": -1 })
    .lean()) as any[];
  // Un release pedido por nombre se compara siempre, aunque ya se haya leído su ficha.
  const checks = only ? new Map<string, OfficialTotalCheck>() : await loadChecks();
  // Lo que nunca se va a comparar no gasta lugar del `--limit`.
  const readByHand = pool.filter((release) => handReadTotal(release));
  const pending = only ? pool : [
    ...readByHand,
    ...pool.filter((release) => !readByHand.includes(release) && isLumpsumSuspect(release) && needsCheck(release, checks.get(release.id))),
  ];
  const candidates = limit > 0 ? pending.slice(0, limit) : pending;
  console.log(`   pool: ${pool.length}, still to compare: ${pending.length}, this run: ${candidates.length}`);

  const rateTable = await loadRateTable();
  console.log(`   rate table: ${Object.keys(rateTable.byMonth).length} months`);

  const readFile = createSiteReader({ timeoutMs: 30_000 });
  let failuresInARow = 0;
  let corrected = 0, notSuspect = 0, notArtifact = 0, noIdCompra = 0, unverified = 0, noRate = 0, skipped = 0;

  /** Recuerda la comparación. Una corrida de prueba no escribe nada. */
  const remember = async (release: any, official: { amount: number; currency: string } | null, verified: boolean, extra: Pick<OfficialTotalCheck, "resolutionsRead" | "resolutionFailedAt"> = { resolutionsRead: 0 }) => {
    const stored = storedTotal(release);
    if (!commit || !stored) return;
    await OfficialTotalCheckModel.updateOne({ _id: release.id }, {
      $set: {
        storedTotal: stored.amount,
        storedCurrency: stored.currency,
        ...(official ? { officialTotal: official.amount, officialCurrency: official.currency } : {}),
        verified,
        ...extra,
        checkedAt: new Date(),
      },
    }, { upsert: true });
  };

  /** Suma un pedido sin respuesta. Verdadero cuando hay que cortar la corrida. */
  const failed = (id: string, error: unknown): boolean => {
    console.warn(`   ? ${id}: ${(error as Error).message}`);
    unverified++;
    if (++failuresInARow < MAX_FAILURES_IN_A_ROW) return false;
    console.warn(`   the official site failed ${failuresInARow} times in a row, stopping: the next run continues here`);
    return true;
  };

  for (const release of candidates) {
    const id = release.id;

    const existingOverride: VerifiedOverride | null = hasVerifiedOverride(release)
      ? ((release.amount as any).verifiedOverride as VerifiedOverride)
      : null;

    if (existingOverride && !force) {
      skipped++;
      continue;
    }

    const suspectSubject = existingOverride ? pristineForSuspectCheck(release, existingOverride) : release;
    const byHand = handReadTotal(suspectSubject);
    if (!byHand && !isLumpsumSuspect(suspectSubject)) {
      console.warn(`   ? ${id}: does not match the lump-sum profile (${describeNotSuspectReason(suspectSubject)}) — skipping`);
      notSuspect++;
      continue;
    }

    const idCompra = idCompraFromOcid(release.ocid ?? "");
    if (!idCompra) {
      // Distinct from `unverified` below: this release has no usable purchase id
      // at all (the ocid never had the canonical `ocds-<pub>-<tail>` shape), as
      // opposed to one that HAS an id_compra but whose page fetch/parse failed.
      // Alphanumeric tails (a6005, i292944) ARE scrapeable now and no longer land
      // here — only a genuinely malformed ocid does.
      console.warn(`   ? ${id}: ocid ${release.ocid} has no usable purchase id — not scrapeable`);
      noIdCompra++;
      continue;
    }

    // Una ficha que ya coincidió con el feed no se vuelve a pedir: falta sólo la resolución.
    const pageAgreed = !byHand && !needsPage(suspectSubject, checks.get(id));
    const stored = storedTotal(release);
    let official: { amount: number; currency: string } | null = byHand ?? (pageAgreed ? storedTotal(suspectSubject) : null);
    let priceList = false;
    try {
      if (!official) {
        const page = await fetchOfficialPage(idCompra);
        priceList = page.priceList && hasFillerQuantity(suspectSubject);
        // Una nómina de precios no compromete plata: su total es cero.
        official = page.total ?? (priceList && stored ? { amount: 0, currency: stored.currency } : null);
      }
    } catch (err) {
      if (failed(id, err)) break;
      await sleep(DELAY_MS);
      continue;
    }
    if (!pageAgreed) failuresInARow = 0;
    if (!official) {
      console.warn(`   ? ${id}: no total on the official page`);
      unverified++;
      await remember(release, null, false);
      await sleep(DELAY_MS);
      continue;
    }

    // The "wrong" total to compare/audit against. On a fresh candidate that is
    // whatever the feed computed; on a --force re-check of an already-corrected
    // release it is the ORIGINAL figure carried on the existing override, never
    // our own previous correction (which would already be close to `official`
    // and trivially fail the artifact-ratio gate below).
    const rateMonth = monthKey(release.date);
    const officialUyu = rateMonth ? toNominalUyu(official.amount, official.currency, rateMonth, rateTable) : null;
    // La ficha y el feed pueden publicar monedas distintas. La comparación se hace entonces en pesos.
    // adjudicacion-67163: 331 tragamonedas por 1.956.866 dólares, que el feed multiplica como pesos.
    const otherCurrency = !existingOverride && stored?.currency !== official.currency;
    const inflatedInPesos = officialUyu !== null && isArtifactConfirmed(suspectSubject.amount.primaryAmount, officialUyu);
    const computed = existingOverride ? existingOverride.previousComputedTotal : byHand?.feedTotal ?? stored?.amount ?? null;
    if (computed === null || (!byHand && otherCurrency && !inflatedInPesos)) {
      console.warn(`   ? ${id}: no stored ${official.currency} total to compare`);
      unverified++;
      await remember(release, official, false);
      await sleep(DELAY_MS);
      continue;
    }

    let sourceUrl = byHand?.url ?? detalleUrl(idCompra);
    let reason: VerifiedOverride["reason"] = byHand?.reason ?? (priceList ? "price-list" : "lumpsum-in-unit-price");
    // La ficha que era una nómina ahora publica un total: con --force, ese total reemplaza al cero.
    const statedSincePriceList = existingOverride?.reason === "price-list" && !priceList;
    const confirmed = statedSincePriceList || (otherCurrency ? inflatedInPesos : isArtifactConfirmed(computed, official.amount));

    if (!byHand && !priceList && !confirmed) {
      let stated: Awaited<ReturnType<typeof readStatedTotal>>;
      try {
        stated = await readStatedTotal(release, readFile, () => sleep(DELAY_MS));
      } catch (err) {
        // La ficha sí se leyó. La resolución queda pendiente.
        await remember(release, pageAgreed ? null : official, true, {
          ...(pageAgreed ? {} : { resolutionsRead: 0 }), resolutionFailedAt: new Date(),
        });
        if (failed(id, err)) break;
        continue;
      }
      failuresInARow = 0;
      const statedUyu = stated && rateMonth ? toNominalUyu(stated.amount, stated.currency, rateMonth, rateTable) : null;
      if (stated && statedUyu !== null && suspectSubject.amount.primaryAmount / statedUyu >= STATED_RATIO_MIN) {
        official = { amount: stated.amount, currency: stated.currency };
        sourceUrl = stated.url;
        reason = "stated-in-resolution";
      }
    }

    if (!byHand && reason === "lumpsum-in-unit-price" && !confirmed) {
      // Auditability-first: log agreement too, not just corrections — an
      // operator reviewing the run needs to see which ids were checked and
      // left alone, not just which ones changed.
      console.log(
        `   ✓ ${id}  official total agrees, left alone` +
        `   (${official.currency} ${computed.toLocaleString()} vs official ${official.amount.toLocaleString()})`
      );
      notArtifact++;
      await remember(release, pageAgreed ? null : official, true, { resolutionsRead: resolutionUrls(release).length });
      await sleep(DELAY_MS);
      continue;
    }

    const primaryAmount = rateMonth
      ? toNominalUyu(official.amount, official.currency, rateMonth, rateTable)
      : null;
    if (primaryAmount === null) {
      console.warn(`   ? ${id}: no BCU rate for ${official.currency} in ${rateMonth} — run seed-historical-rates`);
      // Sin cotización (hoy, la Unidad Reajustable) se vuelve a intentar en 30 días y no en cada corrida.
      await remember(release, official, false);
      noRate++;
      await sleep(DELAY_MS);
      continue;
    }

    // The month whose rate was ACTUALLY applied — toNominalUyu() falls back to
    // the nearest earlier month when release.date's own month is missing from
    // the table, so `rateMonth` above (the release's own month) is not always
    // the one that produced `primaryAmount`. Re-derive and store THAT month.
    const effectiveMonth = effectiveRateMonth(rateTable, rateMonth!);
    if (effectiveMonth === null) {
      // Should be unreachable — toNominalUyu() already found a rate for this
      // (month, table) above. Defensive: never record a rateMonth we can't back up.
      console.warn(`   ? ${id}: could not re-derive the effective rate month for ${rateMonth} — skipping`);
      noRate++;
      await sleep(DELAY_MS);
      continue;
    }

    // Preserve the ORIGINAL previousPrimaryAmount/previousComputedTotal across a
    // forced re-verify, so the audit trail always points at the figure we first
    // replaced rather than at our own previous correction.
    const previousPrimaryAmount = existingOverride
      ? existingOverride.previousPrimaryAmount
      : typeof release.amount?.primaryAmount === "number"
        ? release.amount.primaryAmount
        : null;
    const previousComputedTotal = computed;

    const override: VerifiedOverride = {
      source: "comprasestatales",
      sourceUrl,
      officialTotal: official.amount,
      officialCurrency: official.currency,
      rateMonth: effectiveMonth,
      previousPrimaryAmount,
      previousComputedTotal,
      verifiedAt: new Date(),
      reason,
    };

    // Built EXPLICITLY, never via `{...release.amount, ...}` — a blind spread
    // would carry over stale conversion metadata describing the OLD, wrong
    // conversion (exchangeRateDate/uyiExchangeRate stamped by whatever
    // amount-calculator.ts run last, unrelated to the BCU rate actually used
    // here). A "verified against the official source" record must not display
    // a contradictory rate date (app/pages/contracts/[id].vue renders
    // `amount.exchangeRateDate` under the "Tipo de cambio al" label).
    //   - REMOVED (describe the superseded conversion, not this one):
    //     exchangeRateDate, uyiExchangeRate, wasVersionUpdate, previousAmount
    //   - RESTAMPED: updatedAt — the record genuinely is being updated now
    //   - KEPT as-is (still accurate, unrelated to the currency conversion):
    //     totalItems, originalUYUAmount, hasConvertedAmounts, version
    // Built as one complete object and written in a single $set below — never
    // incrementally. A partially-written override would still satisfy
    // hasVerifiedOverride()'s presence check and permanently mask the release
    // from every future recomputation.
    const amount = {
      totalItems: release.amount?.totalItems,
      originalUYUAmount: release.amount?.originalUYUAmount,
      hasConvertedAmounts: release.amount?.hasConvertedAmounts,
      version: release.amount?.version,
      updatedAt: new Date().toISOString(),
      totalAmounts: official.amount > 0 ? { [official.currency]: official.amount } : {},
      // [id].get.ts derives the native currency from this list; a stale multi-entry
      // list would make it fall back to the nominal figure.
      currencies: official.amount > 0 ? [official.currency] : [],
      hasAmounts: official.amount > 0,
      primaryAmount,
      primaryCurrency: "UYU",
      verifiedOverride: override,
    };

    console.log(
      `   ✎ ${id}  ${Math.round(previousPrimaryAmount ?? 0).toLocaleString()} -> ${Math.round(primaryAmount).toLocaleString()} UYU` +
      `   (${official.currency} ${computed.toLocaleString()} -> ${official.amount.toLocaleString()} @ ${effectiveMonth})`
    );

    if (commit) {
      await ReleaseModel.updateOne({ _id: release._id }, { $set: { amount } });
    }
    corrected++;
    await sleep(DELAY_MS);
  }

  console.log(`\n   corrected     : ${corrected}`);
  console.log(`   not suspect   : ${notSuspect} (see the per-release reasons above)`);
  console.log(`   not artifact  : ${notArtifact} (official total agrees — left alone; see the ✓ lines above)`);
  console.log(`   no id_compra  : ${noIdCompra} (ocid has no usable purchase id)`);
  console.log(`   unverified    : ${unverified} (has an id_compra, but its page fetch/parse failed)`);
  console.log(`   no rate       : ${noRate} (seed exchange_rates for those months)`);
  console.log(`   already done  : ${skipped}`);
  if (!commit) console.log("   🧪 dry run: nothing written. Re-run with --commit.");
  else if (corrected) console.log("   ➜ run refresh-analytics to propagate into the rollups.");
}

if (require.main === module) {
  main()
    .then(async () => {
      await disconnectFromDatabase();
      console.log("✅ Done");
      process.exit(0);
    })
    .catch(async (error) => {
      console.error("❌ Failed:", error);
      await disconnectFromDatabase().catch(() => undefined);
      process.exit(1);
    });
}
