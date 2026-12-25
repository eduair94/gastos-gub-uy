// Relative, not `#shared`: tests/unit runs this file with plain tsx, which does
// not know Nuxt's aliases.
import { catalogCode } from '../../shared/utils/catalog-code'
import { isImplausibleReleaseAmount } from '../../shared/utils/plausible-amount'
import { readerLocale, type ReaderLocale } from './reader-locale'

/**
 * Reading an OCDS release.
 *
 * The source shape is deep and inconsistent — money hangs off
 * `awards[].items[].unit.value`, the tender may have no title, and
 * `date` arrives as a string. Every page needs the same handful of
 * facts, so the extraction lives here once instead of being
 * re-improvised per page.
 */

/**
 * The lifecycle stages a release can carry in `tag`.
 *
 * One OCID spans several releases: a llamado is published, clarified and
 * amended, then adjudicated, then possibly cancelled. Only `award` and
 * `awardUpdate` carry money — a `tenderUpdate` legitimately has no
 * supplier, no items and no amount. Showing those rows unlabelled next
 * to awards is what makes the data look broken, so the stage is a
 * first-class thing the UI must always name.
 */
export const RELEASE_TAGS = [
  'award',
  'awardUpdate',
  'awardCancellation',
  'tender',
  'tenderUpdate',
  'tenderAmendment',
  'tenderCancellation',
] as const

export type ReleaseTag = typeof RELEASE_TAGS[number]

export interface ContractLike {
  id?: string
  ocid?: string
  date?: string | Date
  sourceYear?: number
  sourceUrl?: string | null
  tag?: string[]
  initiationType?: string
  rssLink?: string
  sourceFileName?: string
  parties?: { id?: string, name?: string, roles?: string[] }[]
  supplier?: { id?: string, name?: string, identifier?: { id?: string, legalName?: string }, roles?: string[] }
  tender?: {
    id?: string
    title?: string
    description?: string
    status?: string
    procurementMethod?: string
    procurementMethodDetails?: string
    hasEnquiries?: boolean
    submissionMethod?: string[]
    submissionMethodDetails?: string
    procuringEntity?: { id?: string, name?: string }
    tenderPeriod?: { startDate?: string, endDate?: string }
    enquiryPeriod?: { startDate?: string, endDate?: string }
    amendments?: { id?: string, date?: string, description?: string, amendsReleaseID?: string }[]
    documents?: unknown[]
    items?: unknown[]
  }
  buyer?: { id?: string, name?: string }
  awards?: {
    id?: string
    title?: string
    date?: string
    status?: string
    suppliers?: { id?: string, name?: string }[]
    items?: {
      description?: string
      quantity?: number
      classification?: { id?: string, description?: string }
      unit?: { name?: string, value?: { amount?: number, currency?: string } }
    }[]
  }[]
  amount?: {
    primaryAmount?: number
    primaryCurrency?: string
    currencies?: string[]
    totalAmounts?: Record<string, number>
    hasAmounts?: boolean
    hasConvertedAmounts?: boolean
    originalUYUAmount?: number
    exchangeRateDate?: string
    totalItems?: number
    version?: number
    // Stamped by src/jobs/correct-lumpsum-artifacts.ts when the stored total
    // was a lump sum multiplied by quantity; see `contractVerifiedOverride`.
    verifiedOverride?: unknown
  }
}

/** Every stage tag on the release, filtered to ones we have a label for. */
export function contractTags(c?: ContractLike | null): ReleaseTag[] {
  const raw = Array.isArray(c?.tag) ? c!.tag : []
  return raw.filter((t): t is ReleaseTag => (RELEASE_TAGS as readonly string[]).includes(t))
}

/** The stage to lead with when a release carries more than one tag. */
export function primaryTag(c?: ContractLike | null): ReleaseTag | null {
  const tags = contractTags(c)
  for (const t of RELEASE_TAGS) if (tags.includes(t)) return t
  return null
}

/** Only these stages ever carry money. */
export function isMoneyStage(c?: ContractLike | null): boolean {
  const t = primaryTag(c)
  return t === 'award' || t === 'awardUpdate'
}

/** An adjustment repeats the whole award or only the corrected line. It is never added to the award. */
export function isAdjustment(c?: ContractLike | null): boolean {
  return primaryTag(c) === 'awardUpdate'
}

/** Why this stage shows no amount: not awarded yet, or annulled. */
export function noMoneyKey(c?: ContractLike | null): string {
  return primaryTag(c)?.endsWith('Cancellation') ? 'contract.noMoneyAnnulled' : 'contract.noMoneyStage'
}

const TAG_TONE: Record<ReleaseTag, string> = {
  award: 'tag--activo',
  awardUpdate: 'tag--celeste',
  awardCancellation: 'tag--alerta',
  tender: 'tag--celeste',
  tenderUpdate: 'tag--neutral',
  tenderAmendment: 'tag--neutral',
  tenderCancellation: 'tag--alerta',
}

export function tagTone(tag?: string | null): string {
  return TAG_TONE[tag as ReleaseTag] ?? 'tag--neutral'
}

/**
 * The peso figure to display. Pre-normalised upstream to UYU. The pipeline stores 0 when the source states
 * no price, so 0 reads as "no amount": a list must not print it as a real "$ 0".
 */
export function contractAmount(c?: ContractLike | null): number | null {
  const a = c?.amount?.primaryAmount
  return typeof a === 'number' && Number.isFinite(a) && a !== 0 ? a : null
}

/** El aviso de cada corrección. Las demás razones usan el texto general. */
const VERIFIED_NOTICE: Record<string, { badgeKey: string, helpKey: string }> = {
  'renewal-repeats-contract': { badgeKey: 'contract.verifiedTotalBadge', helpKey: 'contract.verifiedRenewalHelp' },
  'price-list': { badgeKey: 'contract.verifiedPriceListBadge', helpKey: 'contract.verifiedPriceListHelp' },
}
const DEFAULT_NOTICE = { badgeKey: 'contract.verifiedTotalBadge', helpKey: 'contract.verifiedTotalHelp' }

/**
 * The audit record left when a release's header total was corrected against
 * the government's own published figure (see
 * `src/jobs/correct-lumpsum-artifacts.ts`, which stamps
 * `amount.verifiedOverride` — mirrors `shared/utils/verified-override.ts`).
 *
 * Some OCDS items carry a contract LUMP SUM in `unit.value.amount`;
 * multiplying it by quantity inflated the stored total by orders of
 * magnitude. Present only on the handful of releases that job has corrected —
 * everything else returns `null`, and never throws on a malformed or absent
 * override so a bad/partial value can't take the whole page down.
 */
export function contractVerifiedOverride(c?: ContractLike | null): {
  sourceUrl: string
  officialTotal: number
  officialCurrency: string
  previousPrimaryAmount: number | null
  /** Claves de i18n: por qué el total publicado no es el del feed. */
  badgeKey: string
  helpKey: string
} | null {
  const v = c?.amount?.verifiedOverride as Record<string, unknown> | null | undefined
  if (!v || typeof v !== 'object' || typeof v.sourceUrl !== 'string') return null
  return {
    sourceUrl: v.sourceUrl,
    officialTotal: Number(v.officialTotal),
    officialCurrency: String(v.officialCurrency ?? ''),
    previousPrimaryAmount:
      typeof v.previousPrimaryAmount === 'number' ? v.previousPrimaryAmount : null,
    ...(VERIFIED_NOTICE[String(v.reason)] ?? DEFAULT_NOTICE),
  }
}

/**
 * True when the header total is above the plausibility ceiling
 * (`MAX_PLAUSIBLE_RELEASE_UYU`) and no correction job verified it. The site
 * totals already leave such a release out; the contract page must say so, or
 * a $ 392.369 millones fence repair reads as a real figure.
 */
export function contractHasImplausibleAmount(c?: ContractLike | null): boolean {
  return isImplausibleReleaseAmount(contractAmount(c)) && !contractVerifiedOverride(c)
}

/**
 * El monto es plata que el organismo cobra: una concesión, un alquiler o la venta de chatarra.
 * El 25-12-2026 hay 391 registros así, y ninguno mezcla renglones positivos y negativos.
 * Los totales del sitio los dejan afuera (ver app/server/utils/spent-amount.ts).
 */
export function contractIsIncome(c?: ContractLike | null): boolean {
  return (contractAmount(c) ?? 0) < 0
}

export function contractCurrency(c?: ContractLike | null): string {
  return c?.amount?.primaryCurrency || 'UYU'
}

/** True when the source reported more than one currency for this release. */
export function isMixedCurrency(c?: ContractLike | null): boolean {
  return (c?.amount?.currencies?.length ?? 0) > 1
}

/**
 * Qué frase describe este release en un buscador.
 *
 * Sólo una adjudicación con monto y proveedor puede decir «adjudicó $ X a Y».
 * Hasta el 22-12-2026 la decían todas las fichas: 746.760 llamados, aclaraciones
 * y anulaciones de llamado publicaban «adjudicó $ 0 a  el …».
 *
 *  - `award`: adjudicación con monto creíble y proveedor.
 *  - `awardNoAmount`: adjudicación con proveedor y sin un monto que se pueda citar.
 *  - `stage`: el resto. La frase nombra la etapa y el objeto, sin plata.
 */
export type ContractSeoKind = 'award' | 'awardNoAmount' | 'stage'

export function contractSeoKind(c?: ContractLike | null): ContractSeoKind {
  const supplier = c?.awards?.some(a => a.suppliers?.some(s => s.name?.trim()))
  // An adjustment awards nothing: its $ 378 is a corrected line, not what the body awarded.
  if (!isMoneyStage(c) || isAdjustment(c) || !supplier) return 'stage'
  return (contractAmount(c) ?? 0) > 0 && !contractHasImplausibleAmount(c) ? 'award' : 'awardNoAmount'
}

/** Deja un texto como una frase cerrada: con punto, o cortada en un espacio con «…». */
export function clipSentence(text: string, max: number): string {
  const clean = text.trim().replace(/\s+/g, ' ').replace(/[\s.,;:]+$/, '')
  if (clean.length <= max) return clean && !clean.endsWith('…') ? `${clean}.` : clean
  const cut = clean.slice(0, max)
  const space = cut.lastIndexOf(' ')
  return `${cut.slice(0, space > max / 2 ? space : max).replace(/[\s.,;:·-]+$/, '')}…`
}

/** Distinct item descriptions a title may name before it stops listing. */
const TITLE_MAX_PARTS = 2
/** Hard ceiling in characters, for a single very long description. */
const TITLE_MAX_CHARS = 140

/**
 * Joins item descriptions into a title without letting a many-line
 * contract produce a paragraph. Truncation is marked with an ellipsis so
 * the reader knows there is more, and the exact item count is rendered
 * next to it.
 */
function joinCapped(parts: string[]): string {
  const shown = parts.slice(0, TITLE_MAX_PARTS).join(' · ')
  const clipped = parts.length > TITLE_MAX_PARTS
  const base = shown.length > TITLE_MAX_CHARS
    ? `${shown.slice(0, TITLE_MAX_CHARS).replace(/[\s·]+$/, '')}…`
    : shown
  return clipped && !base.endsWith('…') ? `${base}…` : base
}

/**
 * What was bought. Falls back through the layers the source actually
 * populates before giving up — a blank cell tells the reader nothing.
 *
 * Returns '' when the release genuinely has no subject of its own (a
 * clarification, an amendment). Callers should then use
 * `contractTitleFallback` to name the stage instead of printing a bare
 * "Contrato", which is what made those rows look like missing data.
 */
export function contractTitle(c?: ContractLike | null): string {
  const t = c?.tender?.title?.trim()
  if (t) return t

  const awardTitle = c?.awards?.[0]?.title?.trim()
  // Award titles are often just the internal order number (e.g.
  // "R/211203010017"), which is noise as a heading.
  if (awardTitle && !/^[A-Z]?\/?\d[\d/-]*$/.test(awardTitle)) return awardTitle

  // Name what was bought, but a title is a label — not a manifest.
  // `adjudicacion-1356714` has 19 items / 17 distinct descriptions, and
  // joining them all produced a 590-character "title" that broke the
  // table and the detail header. Cap it: the exact count sits in the
  // badge beside it and every line is on the detail page.
  const descs = (c?.awards ?? [])
    .flatMap(a => a.items ?? [])
    .map(i => i.description?.trim() || i.classification?.description?.trim())
    .filter((d): d is string => !!d)
  const unique = [...new Set(descs)]
  if (unique.length) return joinCapped(unique)

  // A tender description can run to a full paragraph — cap it too.
  const tenderDesc = c?.tender?.description?.trim()
  if (tenderDesc) return joinCapped([tenderDesc])

  const tenderItems = (c?.tender?.items ?? []) as { description?: string, classification?: { description?: string } }[]
  const tItems = [...new Set(tenderItems
    .map(i => i.description?.trim() || i.classification?.description?.trim())
    .filter((d): d is string => !!d))]
  if (tItems.length) return joinCapped(tItems)

  return ''
}

/**
 * How to name a release that has no subject line of its own.
 * Returns an i18n key plus params for the caller to translate — utils
 * has no access to `t`, and a hardcoded Spanish string here would break
 * the English locale.
 */
export function contractTitleFallback(c?: ContractLike | null): { key: string, params: Record<string, string> } {
  const tag = primaryTag(c)
  const ref = c?.tender?.id || c?.ocid?.replace(/^ocds-\w+-/, '') || ''
  return {
    key: tag ? `contract.stageTitle.${tag}` : 'common.contract',
    params: { ref },
  }
}

export function contractSuppliers(c?: ContractLike | null): { id?: string, name: string }[] {
  const out = new Map<string, { id?: string, name: string }>()
  for (const a of c?.awards ?? []) {
    for (const s of a.suppliers ?? []) {
      if (s?.name) out.set(s.name, { id: s.id, name: s.name })
    }
  }
  return [...out.values()]
}

export function contractDate(c?: ContractLike | null): Date | null {
  const raw = c?.date ?? c?.awards?.[0]?.date
  if (!raw) return null
  const d = raw instanceof Date ? raw : new Date(raw)
  return Number.isNaN(d.getTime()) ? null : d
}

export function contractYear(c?: ContractLike | null): number | null {
  if (typeof c?.sourceYear === 'number') return c.sourceYear
  return contractDate(c)?.getUTCFullYear() ?? null
}

/** Every award item across every award, flattened for the detail table. */
export function contractItems(c?: ContractLike | null) {
  return (c?.awards ?? []).flatMap(a =>
    (a.items ?? []).map(i => ({
      description: i.description?.trim() || i.classification?.description?.trim() || '',
      // The catalogue code (classification.id) — the key the product page and
      // the price baseline both join on. Carried so the search results dialog
      // can link each line to its product profile.
      code: catalogCode(i.classification?.id),
      codeDescription: i.classification?.description?.trim() || '',
      quantity: i.quantity ?? null,
      unitName: i.unit?.name?.trim() || '',
      unitAmount: i.unit?.value?.amount ?? null,
      currency: i.unit?.value?.currency || 'UYU',
      total: (i.unit?.value?.amount ?? 0) * (i.quantity ?? 1),
      awardId: a.id,
      supplier: a.suppliers?.[0]?.name ?? '',
    })),
  )
}

const STATUS_TAG: Record<string, string> = {
  active: 'tag--activo',
  cancelled: 'tag--alerta',
  complete: 'tag--celeste',
  unsuccessful: 'tag--neutral',
}

export function statusTagClass(status?: string | null): string {
  return STATUS_TAG[status ?? ''] ?? 'tag--neutral'
}

/**
 * es-UY short date, read in UTC.
 *
 * These timestamps are Uruguayan wall-clock stamped with a `Z`: an award
 * dated 1 July is stored `2026-07-01T00:00:00.000Z`. Formatting that in
 * the reader's zone (UTC-3 in Uruguay) rolls it back to 30 June — every
 * midnight date on the site was showing the day before, and
 * contradicting the government's own page. Reading in UTC returns the
 * date the source actually recorded.
 */
/**
 * Formateadores memoizados. NUNCA construyas un `Intl.DateTimeFormat` por llamada.
 *
 * Construirlo resuelve el locale y arma un formateador ICU, que cuesta órdenes
 * de magnitud más que formatear una fecha con uno ya armado. Una tabla del
 * explorador formatea una fecha por fila.
 *
 * El mismo defecto en `app/utils/money.ts` era el 21% del CPU de un worker de
 * producción; ver el perfil del 05-09-2026 y `tests/unit/test-money-formatters.ts`.
 *
 * Las tres formas son fijas y hay dos idiomas, así que alcanzan tres pares: no hace falta
 * cachear por clave. `timeZone: 'UTC'` es obligatorio en las tres — leelo arriba.
 */
function dateFormats(options: Intl.DateTimeFormatOptions): Record<ReaderLocale, Intl.DateTimeFormat> {
  return { 'es-UY': new Intl.DateTimeFormat('es-UY', options), 'en-GB': new Intl.DateTimeFormat('en-GB', options) }
}

const DATE_SHORT = dateFormats({
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
})

const DATE_LONG = dateFormats({
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
})

const DATE_TIME = dateFormats({
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  timeZone: 'UTC',
})

export function formatDate(d?: Date | string | null): string {
  if (!d) return '—'
  const date = d instanceof Date ? d : new Date(d)
  if (Number.isNaN(date.getTime())) return '—'
  return DATE_SHORT[readerLocale()].format(date)
}

export function formatDateLong(d?: Date | string | null): string {
  if (!d) return '—'
  const date = d instanceof Date ? d : new Date(d)
  if (Number.isNaN(date.getTime())) return '—'
  return DATE_LONG[readerLocale()].format(date)
}

/**
 * True when a timestamp carries a real time-of-day rather than midnight.
 *
 * Read in UTC on purpose — see `formatDateTime`.
 */
export function hasTimeOfDay(d?: Date | string | null): boolean {
  if (!d) return false
  const date = d instanceof Date ? d : new Date(d)
  if (Number.isNaN(date.getTime())) return false
  return date.getUTCHours() !== 0 || date.getUTCMinutes() !== 0
}

/**
 * Date + time, rendered in UTC.
 *
 * The source stamps local Uruguayan wall-clock times with a `Z` suffix:
 * a tender closing at 15:00 in Montevideo is stored as
 * `2026-09-30T15:00:00.000Z`. Converting that to America/Montevideo
 * would render 12:00 and contradict the government's own page, which
 * says 15:00. Echoing the source's wall clock is the honest read — a
 * deadline is only useful if it matches the official one.
 */
export function formatDateTime(d?: Date | string | null): string {
  if (!d) return '—'
  const date = d instanceof Date ? d : new Date(d)
  if (Number.isNaN(date.getTime())) return '—'
  if (!hasTimeOfDay(date)) return formatDate(date)
  return DATE_TIME[readerLocale()].format(date)
}

/**
 * The public government page for a purchase — the page a reader opens to
 * check us. Mirrors `server/utils/query.ts#sourceUrl`; keep the two in
 * step.
 *
 * Takes the **ocid**, not the release `id`. The ocid suffix is the
 * government's `id_compra`; `id` differs on adjustment and cancellation
 * records and resolves to an unrelated contract there.
 */
export function govSourceUrl(ocid?: string | null): string | null {
  if (!ocid) return null
  const m = /^ocds-[a-z0-9]+-(.+)$/i.exec(ocid.trim())
  const compraId = (m?.[1] ?? '').trim()
  if (!compraId) return null
  return `https://www.comprasestatales.gub.uy/consultas/detalle/mostrar-llamado/1/id/${encodeURIComponent(compraId)}`
}

/**
 * The government's **award-detail** page, distinct from the call page
 * `govSourceUrl` returns. Mirrors `server/utils/query.ts#awardUrl`.
 *   govSourceUrl -> /consultas/detalle/mostrar-llamado/1/id/{id}
 *   govAwardUrl  -> /consultas/detalle/id/{id}
 */
export function govAwardUrl(ocid?: string | null): string | null {
  if (!ocid) return null
  const m = /^ocds-[a-z0-9]+-(.+)$/i.exec(ocid.trim())
  const compraId = (m?.[1] ?? '').trim()
  if (!compraId) return null
  return `https://www.comprasestatales.gub.uy/consultas/detalle/id/${encodeURIComponent(compraId)}`
}

/** The raw OCDS JSON for one release. Keyed on `id`, unlike the page above. */
export function ocdsJsonUrl(id?: string | null): string | null {
  if (!id) return null
  return `https://www.comprasestatales.gub.uy/ocds/release/${encodeURIComponent(id)}`
}

/**
 * Award-stage OCDS document types — these are published on the adjudicación
 * detail page; every other type (pliego, aclaraciones, …) belongs to the
 * llamado page. Used to route a document to its official page (see
 * `govDocumentUrl`).
 */
const AWARD_DOC_TYPES = new Set([
  'awardNotice',
  'reiteracionGasto',
  'contractSigned',
  'contractAnnexe',
  'cancellationDetails',
])

/**
 * A safe, working link for an OCDS contract document.
 *
 * The feed points every document at a raw government file — an `acta_*.doc`
 * (Acta de adjudicación), `reiter_*.doc` (reiteración) or `pliego_*.pdf` —
 * served over plain `http`. Opened from our https pages the browser blocks that
 * as an insecure download, so the click silently does nothing ("no funciona");
 * even unblocked a `.doc` just force-downloads a Word file. Resolve instead to
 * the official HTML detail page the document is published on — the adjudicación
 * page for award documents, the llamado page for tender ones — which opens in
 * the browser and never downloads. Falls back to the raw file (upgraded to
 * https so it is at least not blocked as mixed content) only when the ocid can't
 * yield a page.
 *
 * Accepts either OCDS `documentType` (release feed) or `type` (AI evidence
 * refs), and an explicit `scope` when the caller already knows the stage.
 */
export function govDocumentUrl(
  doc: { url?: string | null, documentType?: string | null, type?: string | null, scope?: string | null },
  ocid?: string | null,
): string {
  const docType = doc.documentType ?? doc.type ?? undefined
  const isAward = doc.scope === 'award' || (!!docType && AWARD_DOC_TYPES.has(docType))
  const page = isAward ? govAwardUrl(ocid) : govSourceUrl(ocid)
  if (page) return page
  return typeof doc.url === 'string' ? doc.url.replace(/^http:\/\//i, 'https://') : '#'
}
