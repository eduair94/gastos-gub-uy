/** Lee el total de las resoluciones firmadas, para src/jobs/correct-lumpsum-artifacts.ts. */

import { OfficialTotalCheckModel } from "../../../shared/models";
import type { SiteReader } from "./comprasestatales-reader";
import { resolutionUrls, type OfficialTotalCheck } from "./lumpsum-candidates";
import { officialDocumentText } from "./official-document";
import { statedTotal, type StatedTotal } from "./stated-total";

/**
 * Los totales ya comparados, por id de release.
 *
 * TRAMPA: no proyectes campos. `needsCheck` ve un campo ausente como «sin leer», y el job relee siempre
 * las mismas compras.
 */
export async function loadChecks(): Promise<Map<string, OfficialTotalCheck>> {
  const rows = await OfficialTotalCheckModel.find({}).lean();
  return new Map(rows.map((r) => [r._id, r]));
}

const unitPrices = (release: any): Set<number> =>
  new Set((release.awards ?? []).flatMap((a: any) => (a.items ?? []).map((i: any) => i.unit?.value?.amount)));

/**
 * El total que declara la primera resolución que lo dice. `null` si ninguna lo dice o si son escaneos.
 *
 * Lanza si el portal no entrega un archivo y los otros no lo dicen: «no se pudo leer» no es «no declara
 * el total».
 */
export async function readStatedTotal(
  release: any,
  readFile: SiteReader,
  pause: () => Promise<unknown>,
): Promise<(StatedTotal & { url: string }) | null> {
  const prices = unitPrices(release);
  let missing: string | null = null;
  for (const url of resolutionUrls(release)) {
    const { body, notFound } = await readFile(url);
    await pause();
    if (!body && !notFound) missing = url;
    // Un archivo ilegible no aporta: el total del feed queda como está.
    const stated = body && statedTotal(await officialDocumentText(body).catch(() => ""));
    // El precio de un renglón no es el total, aunque el documento lo rotule así.
    if (stated && !prices.has(stated.amount)) return { ...stated, url };
  }
  if (missing) throw new Error(`the portal did not deliver ${missing}`);
  return null;
}
