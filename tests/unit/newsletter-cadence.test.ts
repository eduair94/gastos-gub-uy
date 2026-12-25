/** Quien aceptó «el resumen semanal» recibe el semanal. La migración del 17-08-2026 no es su elección. */
import assert from "node:assert/strict";
import { newsletterCadence, shownSubscription, wasMovedBackToWeekly } from "../../shared/newsletter/cadence";

const august = new Date("2026-08-14T14:14:25Z");
const migrated = new Date("2026-08-17T20:29:46.096Z");
const later = new Date("2026-12-26T12:00:00Z");

assert.equal(newsletterCadence({ subscribed: true, subscribedAt: august, frequency: "daily", frequencyChangedAt: migrated }), "weekly");
assert.equal(newsletterCadence({ subscribed: true, subscribedAt: august }), "weekly");
assert.equal(newsletterCadence({ subscribed: true, subscribedAt: august, frequency: "daily", frequencyChangedAt: later }), "daily", "lo eligió en su cuenta");
assert.equal(newsletterCadence({ subscribed: true, subscribedAt: later, frequency: "daily" }), "daily", "el formulario ya decía que es diario");
assert.equal(newsletterCadence({ subscribed: true, subscribedAt: later }), "daily");
assert.equal(newsletterCadence({ subscribed: true, subscribedAt: later, frequency: "weekly", frequencyChangedAt: later }), "weekly");

assert.equal(wasMovedBackToWeekly({ subscribed: true, subscribedAt: august, frequency: "weekly", frequencyChangedAt: later }), false);
assert.equal(shownSubscription({ subscribed: true, subscribedAt: august, frequency: "daily", frequencyChangedAt: migrated }).frequency, "weekly");
assert.deepEqual(shownSubscription(null), { subscribed: false });

console.log("PASS newsletter-cadence");
