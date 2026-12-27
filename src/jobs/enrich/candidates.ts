import type { FieldSource } from "../../../shared/models/supplier_contacts";
import type { PlaceInfo } from "./types";

export interface EnrichmentSupplier {
  supplierId: string;
  name: string;
  totalValue: number;
  totalContracts: number;
}

export interface StoredPlace {
  address?: string | null;
  locality?: string | null;
  lat?: number | null;
  lng?: number | null;
  hours?: string | null;
  mapsUrl?: string | null;
  placeId?: string | null;
  placeSource?: FieldSource | null;
}

export const CONTACT_ENRICHMENT_VERSION = 7;
export const MAPS_ENRICHMENT_VERSION = 1;

/** Una ficha sin sitio que quedó sin búsqueda web se reintenta a los 7 días. */
const SEARCH_RETRY_MS = 7 * 86_400_000;

export function searchRetryQuery(now = Date.now()) {
  return { website: null, webSearchBlockedAt: { $lt: new Date(now - SEARCH_RETRY_MS) } };
}

export function searchRetryDue(row: { website?: string | null | undefined; webSearchBlockedAt?: Date | null | undefined }, now = Date.now()): boolean {
  return !row.website && !!row.webSearchBlockedAt && row.webSearchBlockedAt.getTime() < now - SEARCH_RETRY_MS;
}

/** Antes de ese día la búsqueda salía por DuckDuckGo, que pide un captcha y devolvía vacío. */
const GOOGLE_SEARCH_SINCE = new Date("2026-12-26T00:00:00.000Z");

/** Un proveedor sin sitio cuya única búsqueda web es anterior a Google. Procesarlo lo saca de la cola. */
export function searchBacklogQuery() {
  return { website: null, enrichedAt: { $lt: GOOGLE_SEARCH_SINCE } };
}

export function searchBacklogDue(row: { website?: string | null | undefined; enrichedAt?: Date | null | undefined }): boolean {
  return !row.website && !!row.enrichedAt && row.enrichedAt < GOOGLE_SEARCH_SINCE;
}

/** Los proveedores adjudicados que el job ya revisó en el día UTC: con ellos se mide el tope diario de la cola. */
export function awardedReviewedTodayQuery(now = Date.now()) {
  return { neverAwarded: { $ne: true }, enrichedAt: { $gte: new Date(new Date(now).setUTCHours(0, 0, 0, 0)) } };
}

export function registryContactQuery(staleBefore: Date, enrichmentVersion = CONTACT_ENRICHMENT_VERSION, now = Date.now()) {
  return {
    neverAwarded: true,
    $or: [
      { enrichmentVersion: { $ne: enrichmentVersion } },
      { enrichedAt: null },
      { enrichedAt: { $exists: false } },
      { enrichedAt: { $lt: staleBefore } },
      searchRetryQuery(now),
    ],
  };
}

export function mapsContactQuery(staleBefore: Date, mapsVersion = MAPS_ENRICHMENT_VERSION) {
  return {
    neverAwarded: true,
    $or: [
      { mapsEnrichmentVersion: { $ne: mapsVersion } },
      { mapsEnrichedAt: null },
      { mapsEnrichedAt: { $exists: false } },
      { mapsEnrichedAt: { $lt: staleBefore } },
    ],
  };
}

export function registryContactToSupplier(row: unknown): EnrichmentSupplier {
  const contact = row as { supplierId?: unknown; name?: unknown };
  return {
    supplierId: String(contact.supplierId ?? ""),
    name: String(contact.name ?? ""),
    totalValue: 0,
    totalContracts: 0,
  };
}

/**
 * Keep the official RUPE/DEI address provenance while applying coordinates and
 * contact evidence from a separately verified Google Maps listing.
 */
export function mergeStoredPlace(
  place: PlaceInfo | null,
  stored: StoredPlace,
  mapsEvidence: PlaceInfo | null = null,
) {
  // El job que no consulta Maps conserva el punto que Maps ya verificó.
  const storedMaps = !mapsEvidence && stored.mapsUrl && stored.lat != null && stored.lng != null ? stored : null;
  return {
    address: place?.address ?? stored.address ?? null,
    locality: place?.locality ?? stored.locality ?? null,
    lat: mapsEvidence?.lat ?? storedMaps?.lat ?? place?.lat ?? stored.lat ?? null,
    lng: mapsEvidence?.lng ?? storedMaps?.lng ?? place?.lng ?? stored.lng ?? null,
    hours: mapsEvidence?.hours ?? place?.hours ?? stored.hours ?? null,
    mapsUrl: mapsEvidence?.mapsUrl ?? place?.mapsUrl ?? stored.mapsUrl ?? null,
    placeId: mapsEvidence?.placeId ?? storedMaps?.placeId ?? place?.placeId ?? stored.placeId ?? null,
    placeSource: place?.source ?? stored.placeSource ?? null,
  };
}
