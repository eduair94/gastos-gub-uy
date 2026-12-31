/** Las compras con una anomalía sin explicación confirmada, leídas de la base. */
import type { Candidate } from "../../../shared/info-requests/select";
import { AnomalyModel, ReleaseModel } from "../../../shared/models";
import { loadRateTable } from "../lib/rate-table";
import { type AnomalyRow, type ReleaseRow, toCandidate } from "./candidate";

export async function collectCandidates(now: Date): Promise<Candidate[]> {
  const anomalies = await AnomalyModel.find({ type: "price_spike", "aiVerdict.explainable": { $in: ["no", "uncertain"] }, "officialReply.explains": { $ne: true } })
    .select("releaseId dataVersion detectedValue currency expectedRange metadata.supplierName metadata.itemQuantity metadata.itemClassification aiVerdict.explainable aiVerdict.dataVersion aiVerdict.scoredAt")
    .lean() as unknown as AnomalyRow[];
  const releases = await ReleaseModel.find({ id: { $in: [...new Set(anomalies.map(a => a.releaseId))] } })
    .select("id ocid date buyer")
    .lean() as unknown as ReleaseRow[];
  // La adjudicación no trae el objeto. Lo publica el llamado, con el mismo ocid.
  const calls = await ReleaseModel.find({ ocid: { $in: releases.flatMap(r => r.ocid ?? []) }, tag: "tender" })
    .select("ocid tender.description")
    .lean() as unknown as { ocid: string; tender?: { description?: string } }[];
  const rates = await loadRateTable();

  const byId = new Map(releases.map(r => [r.id, r]));
  const subjects = new Map(calls.map(c => [c.ocid, c.tender?.description]));
  return anomalies.flatMap((a) => {
    const release = byId.get(a.releaseId);
    const candidate = release && toCandidate(a, release, subjects.get(release.ocid ?? ""), rates, now);
    return candidate ? [candidate] : [];
  });
}
