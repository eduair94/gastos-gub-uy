/** De una anomalía de precio al caso que un pedido puede llevar. Puro: no importa modelos. */
import { requestAuthorityKey } from "../../../shared/info-requests/authorities";
import { askable, type Candidate, type PriceFinding, qualifies } from "../../../shared/info-requests/select";
import { organismLabel } from "../../../shared/organism-body";
import { awardUrl, compraIdFromOcid } from "../../../shared/utils/ocid";
import { monthKey, type RateTable, toNominalUyu } from "../../../shared/utils/real-value";

export interface AnomalyRow {
  releaseId: string;
  dataVersion?: string | undefined;
  detectedValue: number;
  currency?: string | undefined;
  expectedRange: { max: number };
  metadata?: {
    supplierName?: string | undefined;
    itemQuantity?: number | undefined;
    itemClassification?: { description?: string | undefined } | undefined;
  } | undefined;
  aiVerdict?: { explainable?: string | undefined; dataVersion?: string | undefined; scoredAt?: Date | undefined } | undefined;
}

export interface ReleaseRow {
  id: string;
  ocid?: string | undefined;
  date?: Date | string | undefined;
  buyer?: { id?: string | undefined; name?: string | undefined } | undefined;
}

export function toCandidate(a: AnomalyRow, release: ReleaseRow, subject: string | undefined, rates: RateTable, now: Date): Candidate | null {
  const compraId = compraIdFromOcid(release.ocid);
  const officialUrl = awardUrl(release.ocid);
  const authorityKey = requestAuthorityKey(release.buyer?.id);
  const item = a.metadata?.itemClassification?.description?.trim();
  if (!compraId || !officialUrl || !authorityKey || !item || !a.dataVersion) return null;

  const currency = a.currency || "UYU";
  const ceiling = a.expectedRange.max;
  // El feed trunca la cantidad a un entero: media unidad llega como cero.
  const excess = (a.detectedValue - ceiling) * Math.max(1, a.metadata?.itemQuantity ?? 1);
  const excessUyu = toNominalUyu(excess, currency, monthKey(release.date), rates);
  const versionMatches = a.aiVerdict?.dataVersion === a.dataVersion;
  const finding: PriceFinding = { price: a.detectedValue, ceiling, excessUyu, scoredAt: a.aiVerdict?.scoredAt ?? null, versionMatches };
  if (!askable(finding, now)) return null;

  const supplier = a.metadata?.supplierName?.trim();
  return {
    authorityKey,
    notable: a.aiVerdict?.explainable === "no" && qualifies(finding, now),
    purchase: {
      compraId,
      releaseId: release.id,
      organism: organismLabel(release.buyer?.id, release.buyer?.name),
      subject: subject?.trim() || undefined,
      suppliers: supplier ? [supplier] : [],
      officialUrl,
      // Sin cotización queda en cero: sólo ordena, y la nota exige un exceso conocido.
      excessUyu: Math.max(0, excessUyu ?? 0),
      // `dataVersion` es la huella del hallazgo. El `_id` cambia si el detector lo vuelve a crear.
      items: [{ anomalyId: a.dataVersion, description: item, unitPrice: a.detectedValue, currency }],
    },
  };
}
