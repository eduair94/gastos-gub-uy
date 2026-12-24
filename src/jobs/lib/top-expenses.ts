/**
 * Las adjudicaciones más grandes de una ventana, para el newsletter diario y el semanal.
 *
 * TRAMPA. `releases.date` guarda la hora de Uruguay con sufijo `Z`. La ventana llega en instantes
 * reales y se pasa a ese reloj con `sourceClock()`. Sin ese paso la ventana corre tres horas, y las
 * compras cargadas a las 00:00 (97 de 6.500 en diciembre de 2026) caen en el día anterior.
 */
import { ReleaseModel } from "../../../shared/models/release";
import type { INewsletterExpense } from "../../../shared/types/newsletter";
import { sourceClock } from "../../../shared/utils/deadline";

export const MAX_PLAUSIBLE_UYU = Number(process.env.ANALYTICS_MAX_RELEASE_UYU || 50_000_000_000);

export interface ExpenseRelease {
  id?: string | undefined;
  ocid?: string | undefined;
  date?: Date | undefined;
  tender?: { title?: string | undefined } | undefined;
  buyer?: { name?: string | undefined } | undefined;
  awards?: Array<{
    title?: string | undefined;
    suppliers?: Array<{ name?: string | undefined }> | undefined;
    items?: Array<{ description?: string | undefined; classification?: { description?: string | undefined } | undefined }> | undefined;
  }> | undefined;
  amount?: { primaryAmount?: number | undefined } | undefined;
}

export interface TopExpenses {
  topExpenses: INewsletterExpense[];
  eligibleExpenseCount: number;
  totalAmountUyu: number;
}

export function cleanText(value: unknown, fallback: string): string {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();
  return text || fallback;
}

function expenseTitle(doc: ExpenseRelease): string {
  const award = doc.awards?.find(a => a.title?.trim()) ?? doc.awards?.[0];
  const item = award?.items?.[0];
  return cleanText(
    award?.title || doc.tender?.title || item?.description || item?.classification?.description,
    `Adjudicación ${doc.ocid ?? doc.id ?? ""}`.trim(),
  );
}

function supplierNames(doc: ExpenseRelease): string[] {
  return [...new Set(
    (doc.awards ?? [])
      .flatMap(award => award.suppliers ?? [])
      .map(supplier => supplier.name?.trim())
      .filter((name): name is string => !!name),
  )].slice(0, 8);
}

/** El `$match` de la ventana. Aparte para que un test lo mire sin base. */
export function expenseWindow(start: Date, end: Date) {
  return {
    date: { $gte: sourceClock(start), $lt: sourceClock(end) },
    tag: "award",
    "amount.hasAmounts": true,
    "amount.primaryAmount": { $gt: 0, $lte: MAX_PLAUSIBLE_UYU },
  };
}

/** Los renglones que se publican. El que no tiene id, ocid, fecha o monto queda afuera. */
export function toExpenses(docs: ExpenseRelease[]): INewsletterExpense[] {
  return docs.flatMap((doc, index): INewsletterExpense[] => {
    const releaseId = doc.id?.trim();
    const ocid = doc.ocid?.trim();
    const amountUyu = Number(doc.amount?.primaryAmount);
    if (!releaseId || !ocid || !doc.date || !Number.isFinite(amountUyu)) return [];
    return [{
      rank: index + 1,
      releaseId,
      ocid,
      title: expenseTitle(doc),
      ...(doc.buyer?.name ? { buyerName: doc.buyer.name } : {}),
      supplierNames: supplierNames(doc),
      amountUyu,
      publishedAt: new Date(doc.date),
    }];
  });
}

export async function loadTopExpenses(start: Date, end: Date, limit: number): Promise<TopExpenses> {
  const [facet] = await ReleaseModel.aggregate<{
    top?: ExpenseRelease[];
    summary?: Array<{ count: number; totalAmountUyu: number }>;
  }>([
    { $match: expenseWindow(start, end) },
    { $sort: { date: -1, _id: -1 } },
    // An OCDS process may publish more than one award release in the window. The
    // latest record represents it; one ocid is never double-counted.
    { $group: { _id: "$ocid", doc: { $first: "$$ROOT" } } },
    { $replaceWith: "$doc" },
    {
      $facet: {
        top: [
          { $sort: { "amount.primaryAmount": -1, date: -1 } },
          { $limit: limit },
          {
            $project: {
              id: 1,
              ocid: 1,
              date: 1,
              "tender.title": 1,
              "buyer.name": 1,
              "awards.title": 1,
              "awards.suppliers.name": 1,
              "awards.items.description": 1,
              "awards.items.classification.description": 1,
              "amount.primaryAmount": 1,
            },
          },
        ],
        summary: [
          { $group: { _id: null, count: { $sum: 1 }, totalAmountUyu: { $sum: "$amount.primaryAmount" } } },
        ],
      },
    },
  ]).allowDiskUse(true);

  const summary = facet?.summary?.[0];
  return {
    topExpenses: toExpenses(facet?.top ?? []),
    eligibleExpenseCount: summary?.count ?? 0,
    totalAmountUyu: summary?.totalAmountUyu ?? 0,
  };
}
