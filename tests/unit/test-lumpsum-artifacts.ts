// tests/unit/test-lumpsum-artifacts.ts
import assert from "node:assert";
import { hasVerifiedOverride } from "../../shared/utils/verified-override";
import { AMOUNT_ARTIFACTS, pendingArtifacts } from "../../shared/message-spend";
import { amountPipelineExpr } from "../../src/uploaders/release-uploader";
import {
  candidateMatchStage,
  hasFillerQuantity,
  isArtifactConfirmed,
  isLumpsumSuspect,
  LUMPSUM_DEFAULTS,
  needsCheck,
} from "../../src/jobs/lib/lumpsum-candidates";

// hasVerifiedOverride: only true when the audit sub-object is actually present.
assert.equal(hasVerifiedOverride(null), false);
assert.equal(hasVerifiedOverride(undefined), false);
assert.equal(hasVerifiedOverride({}), false);
assert.equal(hasVerifiedOverride({ amount: {} }), false);
assert.equal(hasVerifiedOverride({ amount: { primaryAmount: 100 } }), false);
assert.equal(hasVerifiedOverride({ amount: { verifiedOverride: null } }), false);
assert.equal(
  hasVerifiedOverride({ amount: { verifiedOverride: { source: "comprasestatales" } } }),
  true,
);

// The guard is what protects a correction from a re-sync. Assert the exact shape the
// jobs branch on, including a realistic full override object.
const corrected = {
  id: "adjudicacion-53193",
  amount: {
    primaryAmount: 103_596,
    primaryCurrency: "UYU",
    totalAmounts: { USD: 4201 },
    currencies: ["USD"],
    verifiedOverride: {
      source: "comprasestatales",
      sourceUrl: "https://www.comprasestatales.gub.uy/consultas/detalle/id/53193",
      officialTotal: 4201,
      officialCurrency: "USD",
      rateMonth: "2005-06",
      previousPrimaryAmount: 43_823_788_579.956,
      previousComputedTotal: 1_094_280_000,
      verifiedAt: new Date("2026-07-20T00:00:00Z"),
      reason: "lumpsum-in-unit-price",
    },
  },
};
assert.equal(hasVerifiedOverride(corrected), true);
// An uncorrected release with the same inflated shape must NOT be protected.
assert.equal(
  hasVerifiedOverride({ id: "adjudicacion-31334", amount: { primaryAmount: 40_831_381_689 } }),
  false,
);

// amountPipelineExpr: the hand-authored pipeline decision (release-uploader.ts) for
// whether `amount` is frozen to the stored value or recomputed from the incoming file.
// A protected release must yield the literal "$amount" reference, in full, regardless
// of amountData/incomingAwardsCount — no $cond, no trace of the recomputed value.
const recomputedAmountData = { primaryAmount: 999, primaryCurrency: "UYU" };
assert.deepEqual(amountPipelineExpr(true, recomputedAmountData, 3), "$amount");

// An unprotected release must yield the original $cond, wrapping the recomputed
// amountData verbatim behind $literal, comparing awards-count against the exact
// incomingAwardsCount passed in.
const unprotectedExpr = amountPipelineExpr(false, recomputedAmountData, 3);
assert.deepEqual(unprotectedExpr, {
  $cond: [
    { $gt: [{ $size: { $ifNull: ["$awards", []] } }, 3] },
    "$amount",
    { $literal: recomputedAmountData },
  ],
});

// Every award over the floor is compared, whatever its shape. The old shape rules
// (quantity >= 1000, two priced lines at most, under 50.000 M) hid 51 inflated totals.
const award = (amount: number, totalAmounts: Record<string, number>, extra = {}) =>
  ({ id: "adjudicacion-1", tag: ["award"], amount: { primaryAmount: amount, totalAmounts, ...extra } });

const surypark = award(43_823_788_579.956, { USD: 1_094_280_000 });
assert.equal(isLumpsumSuspect(surypark), true);
// adjudicacion-49180: 450 slot machines at 61.656.802 each (official total 61.656.802).
assert.equal(isLumpsumSuspect(award(27_745_560_900, { UYU: 27_745_560_900 })), true);
// adjudicacion-a30553: over the ceiling of the aggregates, still wrong on its own page.
assert.equal(isLumpsumSuspect(award(1_290_736_755_000, { UYU: 1_290_736_755_000 })), true);
// The floor is inclusive; below it a wrong total moves no published figure.
assert.equal(isLumpsumSuspect(award(1e8, { UYU: 1e8 })), true);
assert.equal(isLumpsumSuspect(award(5_000_000, { UYU: 5_000_000 })), false);
// adjudicacion-5484 mixes pesos and dollars: one official total cannot replace both.
assert.equal(isLumpsumSuspect(award(3_628_000_000, { UYU: 1_499_104_950, USD: 53_159_750 })), false);
assert.deepEqual(candidateMatchStage()["amount.verifiedOverride"], { $exists: false });

// A page already read is not requested again unless the feed changes the total.
const now = new Date("2026-12-24T00:00:00Z");
const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000);
const stored = 1_094_280_000;
const usd = "USD";
assert.equal(needsCheck(surypark, undefined, now), true);
assert.equal(needsCheck(surypark, { storedTotal: stored, storedCurrency: usd, verified: true, checkedAt: daysAgo(400) }, now), false);
// La reparación de moneda conserva el número: 40,5 millones de pesos pasan a ser de dólares.
assert.equal(needsCheck(surypark, { storedTotal: stored, storedCurrency: "UYU", verified: false, checkedAt: daysAgo(1) }, now), true);
assert.equal(needsCheck(surypark, { storedTotal: 5, storedCurrency: usd, verified: true, checkedAt: daysAgo(1) }, now), true);
assert.equal(needsCheck(surypark, { storedTotal: stored, storedCurrency: usd, verified: false, checkedAt: daysAgo(0.5) }, now), false);
assert.equal(needsCheck(surypark, { storedTotal: stored, storedCurrency: usd, verified: false, checkedAt: daysAgo(2) }, now), true);

// A corrected release leaves the hand-made subtraction of /analytics/mensajes.
assert.equal(pendingArtifacts([]).length, AMOUNT_ARTIFACTS.length);
assert.equal(pendingArtifacts(["adjudicacion-72091"]).some(a => a.releaseId === "adjudicacion-72091"), false);

// Confirmation compares the computed total against the official one.
assert.equal(isArtifactConfirmed(1_094_280_000, 4201), true);  // ~260,000x -> artifact
assert.equal(isArtifactConfirmed(4300, 4201), false);          // agrees -> not an artifact
assert.equal(isArtifactConfirmed(9000, 4201), false);          // ~2x -> below ratioMin, not ours
assert.equal(isArtifactConfirmed(4201, 0), false);             // guard against divide-by-zero
assert.equal(LUMPSUM_DEFAULTS.ratioMin, 5);

// An amendment (awardUpdate) holds only an adjustment, never the purchase total:
// writing the official total onto one would mis-attribute it. Known live example:
// ajuste_adjudicacion-28580, 60,000 KG x USD 4,492/kg.
assert.equal(isLumpsumSuspect({ ...surypark, id: "ajuste_adjudicacion-28580", tag: ["awardUpdate"] }), false);
assert.equal(isLumpsumSuspect({ ...surypark, tag: undefined }), false);

// A release already corrected must not be selected again.
assert.equal(isLumpsumSuspect(award(43_823_788_579.956, { USD: stored }, { verifiedOverride: { source: "comprasestatales" } })), false);

// isArtifactConfirmed at exactly ratioMin (5) -> counts as confirmed (the bound is >=).
assert.equal(isArtifactConfirmed(5000, 1000), true);

// Una nómina repite la cantidad en casi todos los renglones. Una compra de verdad no.
const lines = (...quantities: number[]) => ({ awards: [{ items: quantities.map((quantity) => ({ quantity })) }] });
assert.equal(hasFillerQuantity(lines(...Array(44).fill(10000), 1, 2)), true);
assert.equal(hasFillerQuantity(lines(24000, 500, 60000, 24000, 12, 24000)), false);
assert.equal(hasFillerQuantity(lines(10000)), false);
// Cinco lotes iguales, o cinco servicios por 12 meses: la cantidad es de verdad.
assert.equal(hasFillerQuantity(lines(1, 1, 1, 1, 1)), false);
assert.equal(hasFillerQuantity(lines(12, 12, 12, 12, 12, 12)), false);
assert.equal(hasFillerQuantity({ awards: [{ items: [{}, {}, {}, {}, {}] }] }), false);
assert.equal(hasFillerQuantity({}), false);

console.log("ok: lumpsum artifacts");
