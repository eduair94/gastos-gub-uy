import { createError, defineEventHandler, getRouterParam } from 'h3'
import { isValidObjectId } from 'mongoose'
import type { IRelease } from '../../../../shared/types/database'
import { contractIdCandidates } from '../../utils/contract-id'
import { connectToDatabase } from '../../utils/database'
import { ActaBiddersModel, CallBiddersModel, InfoRequestModel, TcrResolutionModel, ContractItemFeaturesModel, ItemPriceBaselineModel, ReleaseModel } from '../../utils/models'
import { awardUrl, compraIdFromOcid, ocdsJsonUrl, sourceUrl } from '../../utils/query'
import { loadRateTable } from '../../utils/rates'
import { publicInfoRequest } from '../../utils/info-request-public'
import { attachSupplierIds } from '../../utils/supplier-records'
import { totalTodayUyu } from '../../../../shared/utils/real-value'
import { canonicalUnit } from '../../../../shared/utils/units'
import { pickPartyContact } from '../../../../shared/utils/contact-point'
import type { IContactPoint } from '../../../../shared/types/database'
import type { IInfoRequest } from '../../../../shared/models/info_request'

/**
 * The reference price distribution for each item this contract bought.
 *
 * This is the exact data the price-alert job scores against
 * (`item_price_baselines`, keyed by classification + currency + unit over
 * a trailing 36-month window). Attaching it lets the detail page show
 * "compared against N similar purchases, usual range X–Y" — answering the
 * reader's question of what the alert's comparison actually is, from a
 * compound-indexed point lookup rather than an unindexed live scan of the
 * 2.2M-row releases collection.
 */
async function itemBaselines(contract: IRelease) {
  const keys = new Map<string, { classificationId: string, currency: string, unitName: string }>()
  // What this contract actually paid, per key — recurringPrices is intersected
  // against it below, so the page only receives the matches it can ever use.
  const paidByKey = new Map<string, Set<number>>()
  for (const award of contract.awards ?? []) {
    for (const item of award.items ?? []) {
      const classificationId = item.classification?.id?.trim()
      if (!classificationId) continue
      const currency = item.unit?.value?.currency?.trim() || 'UYU'
      // The baseline stores the CANONICAL unit (lowercased, unidad-folded — see
      // shared/utils/units). The award item carries the raw "FRASCO"/"Unidad",
      // so match on the canonical form or the point lookup silently misses and
      // the price-reference/alert row for that item vanishes.
      const unitName = canonicalUnit(item.unit?.name)
      const key = `${classificationId}|${currency}|${unitName}`
      keys.set(key, { classificationId, currency, unitName })
      const paid = item.unit?.value?.amount
      if (typeof paid === 'number' && paid > 0) {
        if (!paidByKey.has(key)) paidByKey.set(key, new Set())
        paidByKey.get(key)!.add(paid)
      }
    }
  }
  if (!keys.size) return {}

  const rows = await ItemPriceBaselineModel
    .find({ $or: [...keys.values()] })
    .select('classificationId currency unitName n p25 p50 p75 p95 min max recurringPrices')
    .maxTimeMS(4000)
    .lean()
    .catch(() => [])

  const out: Record<string, unknown> = {}
  for (const b of rows as Array<Record<string, unknown>>) {
    const key = `${b.classificationId}|${b.currency}|${b.unitName}`
    // Tariff/list prices this item recurs at (e.g. legal timbre denominations).
    // The page uses an exact match to present such prices as a known tariff
    // instead of "way above range" — a timbre de parto at its official 590
    // is not an overpayment however far it sits from the p95. Only the prices
    // this contract actually paid are shipped: the full per-baseline array is
    // unbounded (thousands of entries on high-volume classifications) and the
    // page can only ever match its own items against it.
    const paid = paidByKey.get(key)
    const recurring = Array.isArray(b.recurringPrices) && paid
      ? (b.recurringPrices as number[]).filter(p => paid.has(p))
      : []
    out[key] = {
      n: b.n, p25: b.p25, p50: b.p50, p75: b.p75, p95: b.p95, min: b.min, max: b.max,
      ...(recurring.length ? { recurringPrices: recurring } : {}),
    }
  }
  return out
}

/**
 * The "objeto del llamado" — the free-text subject of the purchase.
 *
 * It is published on the TENDER-stage release (`tag: 'tender'`, id
 * `llamado-<compra>`) and is EMPTY on the award/adjustment releases that
 * share the ocid — so an award page (e.g. `adjudicacion-1354176`, which the
 * card and the price-anomaly triage both key on) would otherwise show only
 * the item name ("TRANSPORTE CON CHOFER") and never the actual object ("…
 * traslado para 46 pasajeros … Paysandú … Rocha"). When the release in hand
 * carries no description of its own, borrow the tender sibling's — a single
 * point lookup on the ocid.
 */
// The tender-stage sibling (same ocid) supplies both the borrowed description
// (award releases carry none) and the contracting-unit contact, which lives on
// parties[].contactPoint — award releases don't carry it. One query for both.
// The contact is the official, state-published purchasing contact — public data.
async function siblingTenderInfo(contract: IRelease): Promise<{ description: string | null, contact: IContactPoint | undefined }> {
  // The award release's own parties rarely carry a contact; prefer it if present.
  let contact = pickPartyContact((contract as unknown as { parties?: unknown[] }).parties as never)

  const needDescription = !contract.tender?.description?.trim()
  if (!contract.ocid) return { description: null, contact }

  // The tender-stage sibling (same ocid): its description AND its parties.
  const sib = await ReleaseModel.findOne(
    { ocid: contract.ocid, tag: 'tender' },
    { 'tender.description': 1, 'parties': 1 },
  ).maxTimeMS(3000).lean().catch(() => null) as { tender?: { description?: string }, parties?: unknown[] } | null

  if (!contact) contact = pickPartyContact(sib?.parties as never)

  let description: string | null = null
  if (needDescription) {
    if (sib?.tender?.description?.trim()) {
      description = sib.tender.description.trim()
    }
    else {
      // The object scraped from the gov page (cached), for compras OCDS
      // describes nowhere at all — e.g. "Sistema Veeam". Populated lazily by the
      // features endpoint and the AI triage job; null until first scraped.
      const compraId = compraIdFromOcid(contract.ocid)
      if (compraId) {
        const feat = await ContractItemFeaturesModel.findOne(
          { compraId },
          { object: 1 },
        ).maxTimeMS(3000).lean().catch(() => null) as { object?: string } | null
        if (feat?.object?.trim()) description = feat.object.trim()
      }
    }
  }

  return { description, contact }
}

export default defineEventHandler(async (event) => {
  try {
    await connectToDatabase()

    const contractId = getRouterParam(event, 'id')

    if (!contractId) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Contract ID is required',
      })
    }

    // Una consulta puntual por forma, en orden. La primera acierta casi siempre.
    const lookups: Array<Record<string, string>> = [
      ...contractIdCandidates(contractId).map(id => ({ id })),
      { ocid: contractId },
      ...(isValidObjectId(contractId) ? [{ _id: contractId }] : []),
    ]
    let contract: IRelease | null = null
    for (const lookup of lookups) {
      contract = await ReleaseModel.findOne(lookup).lean() as IRelease | null
      if (contract) break
    }

    if (!contract) {
      throw createError({
        statusCode: 404,
        statusMessage: 'Contract not found',
      })
    }

    // The object text, item baselines, and rate table are independent — run
    // them together.
    const [baselines, sibling, rateTable] = await Promise.all([
      itemBaselines(contract),
      siblingTenderInfo(contract),
      loadRateTable(),
    ])
    const borrowedDescription = sibling.description

    // The contract amount in TODAY's pesos: each NATIVE total (in its own
    // currency) converted to UYU at its OWN month's BCU rate, then deflated by
    // the Unidad Indexada to today. Null when the contract's month or any of its
    // currencies is outside the rate table — the page then shows only the
    // nominal figure.
    //
    // Crucially, use the native currency (e.g. USD from `totalAmounts.USD`), NOT
    // `primaryAmount`: for a foreign contract `primaryAmount` is already a UYU
    // conversion done at the *current* rate, which is exactly the error this
    // fixes. `primaryCurrency` is 'UYU' on foreign contracts, so it can't be
    // trusted as the native currency; `currencies` carries the real one.
    const amt = (contract as unknown as { amount?: { currencies?: string[], totalAmounts?: Record<string, number>, primaryAmount?: number } }).amount ?? {}
    const currencies = Array.isArray(amt.currencies) ? amt.currencies.filter(Boolean) : []
    const nativeCurrency = currencies.length === 1 ? currencies[0]! : 'UYU'
    const realTodayAmount = totalTodayUyu(amt.totalAmounts, (contract as unknown as { date?: string | Date }).date, rateTable)

    // Bidders recovered from the acta de adjudicación, keyed on the CALL (ocid) because that is
    // what they bid on. Absent for most contracts — only ~6% of actas enumerate the offers — and a
    // miss must stay null rather than becoming a zero.
    const actaBidders = contract.ocid
      ? await ActaBiddersModel.findOne(
        { ocid: contract.ocid, found: true },
        { _id: 0, count: 1, bidders: 1, marker: 1, excerpt: 1, actaUrl: 1, probedAt: 1 },
      ).lean()
      : null

    // The same question, from the far better source: the gov HTML detail page publishes a
    // "Proveedores participantes" block on ~100% of awarded purchases, with document and RUT
    // per bidder. The acta above only enumerates in ~6-8% of cases, so this is what the page
    // leads with; the acta stays as the prose fallback. A miss is still null, never zero —
    // an open purchase has not published its bidders yet, which is not "nobody competed".
    const callBidders = contract.ocid
      ? await CallBiddersModel.findOne(
        { ocid: contract.ocid, found: true },
        { _id: 0, count: 1, bidders: 1, sourceUrl: 1, probedAt: 1 },
      ).lean()
      : null

    // Rulings of the Court of Accounts that name THIS purchase. Tied by
    // <organism, "Licitación Pública 5/2021"> — see src/jobs/scrape-tcr-resolutions.ts.
    // The HTML archive publishes only the VISTO, so this can say the Court ruled on the
    // purchase and link the PDF; it can never claim the spending was observed.
    const tcr = contract.ocid
      ? await TcrResolutionModel.find(
        { matchedOcid: contract.ocid },
        { _id: 0, tcrId: 1, date: 1, organism: 1, subject: 1, expediente: 1, visto: 1, pdfUrl: 1, sourceUrl: 1 },
      ).sort({ resolvedAt: -1 }).limit(5).lean()
      : []

    // El pedido de documentos que hizo el sitio sobre esta compra. Es un agregado: si falla, la
    // ficha sale igual.
    const compraId = compraIdFromOcid(contract.ocid)
    const infoRequest = compraId
      ? await InfoRequestModel.findOne({ 'purchases.compraId': compraId }).maxTimeMS(3000).lean<IInfoRequest>().catch(() => null)
      : null

    // Calculate additional fields for the detailed view
    const enhancedContract = {
      ...contract,
      // Award releases carry no `tender.description`; borrow the tender
      // sibling's so the page's subject line and the AI triage both see the
      // real object of the purchase. Only set when the release lacked one.
      tender: borrowedDescription
        ? { ...contract.tender, description: borrowedDescription }
        : contract.tender,
      // Contracting-unit contact (name/email/phone), from the tender sibling's
      // parties. Public data from comprasestatales, shown verbatim.
      ...(sibling.contact ? { contact: sibling.contact } : {}),
      // The human-facing government page, keyed on ocid — `id` resolves
      // to a DIFFERENT contract on adjustment/cancellation records.
      // See server/utils/query.ts#sourceUrl.
      sourceUrl: sourceUrl(contract.ocid),
      // The government's award-detail page (distinct from the call page).
      awardUrl: awardUrl(contract.ocid),
      // The raw OCDS document for this specific release, keyed on id.
      ocdsUrl: ocdsJsonUrl(contract.id),
      totalAmount: contract.awards?.reduce((total, award) => {
        const awardTotal = award.items?.reduce((awardSum, item) => {
          return awardSum + (item.unit?.value?.amount || 0)
        }, 0) || 0
        return total + awardTotal
      }, 0) || 0,
      supplierCount: contract.awards?.reduce((count, award) => {
        return count + (award.suppliers?.length || 0)
      }, 0) || 0,
      itemCount: contract.awards?.reduce((count, award) => {
        return count + (award.items?.length || 0)
      }, 0) || 0,
      documentCount: (contract.tender?.documents?.length || 0)
        + (contract.awards?.reduce((count, award) => {
          return count + (award.documents?.length || 0)
        }, 0) || 0),
      // Keyed `classificationId|currency|unitName` — the page looks each
      // item up by the same key.
      itemBaselines: baselines,
      // Who else bid, when the acta de adjudicación enumerated them. The OCDS feed never says:
      // tender.tenderers is 0% populated corpus-wide, so this is the only route to it. Roughly 6%
      // of actas enumerate, so null here is the NORMAL case and the page must read it as "the acta
      // did not say" — never as "no competition". See shared/acta-bidders.ts.
      bidders: actaBidders,
      callBidders: callBidders
        ? { ...callBidders, bidders: await attachSupplierIds(callBidders.bidders ?? []) }
        : null,
      tcr,
      infoRequest: publicInfoRequest(infoRequest, compraId ?? undefined),
      // The amount restated in today's pesos (see above). `realNativeCurrency`
      // lets the page note when a conversion from USD/EUR also happened.
      realTodayAmount,
      realNativeCurrency: nativeCurrency,
    }

    return {
      success: true,
      data: enhancedContract,
    }
  }
  catch (error) {
    // El re-lanzamiento va primero: un 404 no es una falla del servidor y no debe ensuciar
    // el log de errores. Ver el mismo arreglo en suppliers/[id].get.ts.
    if (error.statusCode) {
      throw error
    }

    console.error('Error fetching contract details:', error)
    throw createError({
      statusCode: 500,
      cause: error,
      statusMessage: 'Failed to fetch contract details',
    })
  }
})
