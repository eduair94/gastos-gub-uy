/** Un llamado de MEVIR con la forma de un llamado del feed. Puro. */
import { isAnnex, isClarification, mevirCallUrl, mevirFileUrl, orderedFiles } from "../../../../shared/open-calls/mevir-feed";
import type { MevirCall } from "../../../../shared/open-calls/mevir-feed";
import { normalizeText } from "../../../../shared/utils/text";
import { buildSearchText, deriveStatus } from "../project";
import type { OpenCallProjection } from "../project";

export const MEVIR_BUYER = { id: "mevir", name: "MEVIR - Dr. Alberto Gallinal Heber" };

const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();

/** El feed escribe la hora de Uruguay con «Z» (ver shared/utils/deadline.ts). Acá se escribe igual. */
const sourceDate = (local: string): Date => new Date(`${local}Z`);

const NOTICE = /cambi|atencion|agreg|aclara|prorrog|modific|correg|posterg|descarg/;

/**
 * El título y el aviso que MEVIR le agrega cuando cambia algo:
 * «CP S5226 - Servicio de Salud Ocupacional\n"CAMBIOS EN EL PLIEGO PARTICULAR…"».
 */
export function splitHeading(heading: string): { title: string; notice?: string | undefined } {
  const [, title, notice] = /^([^\n"“]+?)\s*(?:[\n"“]\s*([\s\S]+))?$/.exec(heading.trim()) ?? [];
  // Una comilla también es una pulgada o un nombre propio: sólo se separa lo que habla de un cambio.
  if (!title || !notice || !NOTICE.test(normalizeText(notice))) return { title: oneLine(heading) };
  return { title: oneLine(title), notice: oneLine(notice).replace(/^["“]+|["”]+$/g, "") };
}

export function parseMevirCall(call: MevirCall, now: Date): OpenCallProjection {
  const { title, notice } = splitHeading(call.heading);
  const endDate = sourceDate(call.deadline);
  // «Se deja sin efecto» va en el lugar del adjudicatario.
  const withdrawn = normalizeText(call.winner).includes("sin efecto");
  const derived = deriveStatus({
    latestTenderKind: notice ? "ajuste_llamado" : call.files.some(isClarification) ? "aclar_llamado" : "llamado",
    tenderStatus: withdrawn ? "cancelled" : undefined,
    endDate,
    hasAward: call.state === "ADJUDICADO" && !withdrawn,
  }, now);
  const compraId = `mevir-${call.id}`;
  const description = [
    notice,
    call.place && `Lugar: ${oneLine(call.place)}`,
    call.delivery && `Entrega de ofertas: ${oneLine(call.delivery)}`,
  ].filter(Boolean).map((part) => `${String(part).replace(/\.$/, "")}.`).join(" ");

  return {
    compraId,
    source: "mevir",
    sourceUrl: mevirCallUrl(call.id),
    latestReleaseId: compraId,
    sourceReleaseIds: [],
    title,
    description: description || undefined,
    buyer: MEVIR_BUYER,
    procuringEntity: {},
    procurementMethodDetails: "Concurso de Precios",
    status: call.state === "CERRADO" && derived !== "cancelled" ? "closed" : derived,
    publishDate: call.published ? sourceDate(call.published) : undefined,
    tenderPeriod: { endDate },
    items: [],
    classificationSet: [],
    searchText: buildSearchText(title, `${description} ${MEVIR_BUYER.name}`, []),
    documents: orderedFiles(call).map((file) => ({
      title: file.name.replace(/\.[a-z]{3,4}$/i, "") || undefined,
      url: mevirFileUrl(file.uuid),
      format: file.mime || undefined,
      documentType: isClarification(file) ? "clarifications" : isAnnex(file) ? "submissionDocuments" : "biddingDocuments",
    })),
  };
}
