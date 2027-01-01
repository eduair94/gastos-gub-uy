// Run: npx tsx tests/unit/test-contact-enrichment-candidates.ts
import assert from "node:assert/strict";
import {
  awardedReviewedTodayQuery,
  mergeStoredPlace,
  mapsContactQuery,
  registryContactQuery,
  registryContactToSupplier,
  searchBacklogDue,
  searchBacklogQuery,
  searchRetryDue,
} from "../../src/jobs/enrich/candidates";

const staleBefore = new Date("2025-01-01T00:00:00.000Z");
const now = Date.parse("2026-12-30T00:00:00.000Z");
const weekAgo = new Date("2026-12-23T00:00:00.000Z");
assert.deepEqual(registryContactQuery(staleBefore, undefined, now), {
  neverAwarded: true,
  $or: [
    { enrichmentVersion: { $ne: 7 } },
    { enrichedAt: null },
    { enrichedAt: { $exists: false } },
    { enrichedAt: { $lt: staleBefore } },
    { website: null, webSearchBlockedAt: { $lt: weekAgo } },
  ],
});
const blocked = new Date("2026-12-20T00:00:00.000Z");
assert.equal(searchRetryDue({ website: null, webSearchBlockedAt: blocked }, now), true);
assert.equal(searchRetryDue({ website: "https://x.uy", webSearchBlockedAt: blocked }, now), false);
assert.equal(searchRetryDue({ website: null, webSearchBlockedAt: new Date("2026-12-29T00:00:00.000Z") }, now), false);
assert.equal(searchRetryDue({ website: null }, now), false);

const beforeGoogle = new Date("2026-12-25T23:59:59.000Z");
const withGoogle = new Date("2026-12-26T00:00:00.000Z");
assert.equal(searchBacklogDue({ website: null, enrichedAt: beforeGoogle }), true);
assert.equal(searchBacklogDue({ website: null, enrichedAt: withGoogle }), false);
assert.equal(searchBacklogDue({ website: "https://x.uy", enrichedAt: beforeGoogle }), false);
assert.equal(searchBacklogDue({ website: null, enrichedAt: null }), false);
assert.deepEqual(searchBacklogQuery(), { website: null, enrichedAt: { $lt: withGoogle } });
assert.deepEqual(awardedReviewedTodayQuery(Date.parse("2026-12-30T17:45:00.000Z")), {
  neverAwarded: { $ne: true },
  enrichedAt: { $gte: new Date("2026-12-30T00:00:00.000Z") },
});

assert.deepEqual(mapsContactQuery(staleBefore), {
  neverAwarded: true,
  $or: [
    { mapsEnrichmentVersion: { $ne: 1 } },
    { mapsEnrichedAt: null },
    { mapsEnrichedAt: { $exists: false } },
    { mapsEnrichedAt: { $lt: staleBefore } },
  ],
});

assert.deepEqual(
  registryContactToSupplier({ supplierId: "UY-RUT-123", name: "Empresa" }),
  {
    supplierId: "UY-RUT-123",
    name: "Empresa",
    totalValue: 0,
    totalContracts: 0,
  },
);

// Sin consultar Maps, el punto que Maps verificó gana sobre el del registro. La dirección oficial se conserva.
{
  const registry = { address: "Nueva 456", locality: "Canelones", lat: -34.5, lng: -56.3, placeId: "rupe-1", hours: null, mapsUrl: null, source: "rupe" as const };
  const fromMaps = { address: "Vieja 1", lat: -34.9, lng: -56.2, placeId: "maps-1", mapsUrl: "https://maps.google.com/?cid=1" };
  const kept = mergeStoredPlace(registry, fromMaps);
  assert.deepEqual([kept.address, kept.lat, kept.lng, kept.placeId], ["Nueva 456", -34.9, -56.2, "maps-1"]);
  const moved = mergeStoredPlace(registry, { ...fromMaps, mapsUrl: null });
  assert.deepEqual([moved.lat, moved.lng, moved.placeId], [-34.5, -56.3, "rupe-1"]);

  const pending = { ...registry, lat: null, lng: null, placeId: null, locality: null };
  const old = { ...fromMaps, locality: "Salto", placeSource: "rupe" as const };
  const changed = mergeStoredPlace(pending, { ...old, mapsUrl: null });
  assert.deepEqual([changed.address, changed.locality, changed.lat, changed.lng, changed.placeId],
    ["Nueva 456", null, null, null, null]);
  const verified = mergeStoredPlace(pending, old);
  assert.deepEqual([verified.lat, verified.lng, verified.placeId], [-34.9, -56.2, "maps-1"]);

  const removed = mergeStoredPlace(null, { ...old, mapsUrl: null }, null, { emails: [], rupeEstado: "ACTIVO" });
  assert.deepEqual([removed.address, removed.locality, removed.lat, removed.lng, removed.placeId],
    [null, null, null, null, null], "El RUPE retiró el domicilio.");
  const miss = mergeStoredPlace(null, old, null, { emails: [] });
  assert.deepEqual([miss.address, miss.locality, miss.lat], ["Vieja 1", "Salto", -34.9]);
  const dei = mergeStoredPlace(null, { ...old, placeSource: "dei" }, null, { emails: [], rupeEstado: "ACTIVO" });
  assert.equal(dei.address, "Vieja 1");
}

assert.deepEqual(
  mergeStoredPlace(null, {
    address: "18 de Julio 123",
    locality: "Montevideo",
    lat: -34.9,
    lng: -56.2,
    placeSource: "rupe",
  }),
  {
    address: "18 de Julio 123",
    locality: "Montevideo",
    lat: -34.9,
    lng: -56.2,
    hours: null,
    mapsUrl: null,
    placeId: null,
    placeSource: "rupe",
  },
);

assert.deepEqual(
  mergeStoredPlace(
    {
      address: "Nueva 456",
      locality: "Canelones",
      lat: -34.5,
      lng: -56.3,
      hours: "9-18",
      mapsUrl: "https://maps.example/place",
      placeId: "place-1",
      source: "googleMaps",
    },
    { address: "Vieja 123", placeSource: "rupe" },
  ),
  {
    address: "Nueva 456",
    locality: "Canelones",
    lat: -34.5,
    lng: -56.3,
    hours: "9-18",
    mapsUrl: "https://maps.example/place",
    placeId: "place-1",
    placeSource: "googleMaps",
  },
);

assert.deepEqual(
  mergeStoredPlace(
    {
      address: "3, PLACES DES BERGUES, 1211 GENEVA",
      locality: null,
      lat: -32.522779,
      lng: -55.765835,
      hours: null,
      mapsUrl: null,
      placeId: "rupe-geocode",
      source: "rupe",
    },
    {},
    {
      address: "Quai des Bergues 3, Genève, Suiza",
      locality: null,
      lat: 46.2070348,
      lng: 6.145815,
      hours: "lunes: 8:00–18:00",
      mapsUrl: "https://maps.google.com/?cid=vitol",
      placeId: "google-vitol",
      source: "googleMaps",
    },
  ),
  {
    address: "3, PLACES DES BERGUES, 1211 GENEVA",
    locality: null,
    lat: 46.2070348,
    lng: 6.145815,
    hours: "lunes: 8:00–18:00",
    mapsUrl: "https://maps.google.com/?cid=vitol",
    placeId: "google-vitol",
    placeSource: "rupe",
  },
);

console.log("contact enrichment candidate helpers: ok");
