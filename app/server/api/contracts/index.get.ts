import { createError, defineEventHandler, getQuery } from 'h3'
import type { PipelineStage } from 'mongoose'
import { ReleaseModel } from '../../../../shared/models/release'
import { connectToDatabase, mongoose } from '../../utils/database'
import { awardIdsForRut } from '../../utils/contact-awards'
import { planClauses } from '../../utils/plan-clauses'
import { procedureTitles } from '../../utils/procedure-search'
import { everyWordClause, identifierClause, phraseClause, planSearch, searchWords, wordClause, COMMON_WORD_LIMIT, type SearchPlan } from '../../utils/contract-search'
import { organismClause, type NamedOrganism } from '../../utils/organism-search'
import { isTimeLimitError } from '../../utils/search-contracts'
import { createSharedCache } from '../../utils/shared-cache'
import { excludesTenderStages } from '../../../../shared/utils/release-stages'
import { isOrganismId } from '../../../../shared/organism-body'
import { isSupplierId } from '../../../../shared/utils/supplier-id'
import { isQuoted, numberParam, safeRegex, sanitizeSearch, searchPattern, sourceUrl, toArray, toInt, toNameCandidates, ownValue } from '../../utils/query'

/** Fields that may be sorted on. All are indexed except `title`. */
const SORT_FIELDS: Record<string, string> = {
  date: 'date',
  year: 'sourceYear',
  status: 'tender.status',
  ocid: 'ocid',
  title: 'tender.title',
  buyer: 'buyer.name',
  supplier: 'awards.suppliers.name',
  amount: 'amount.primaryAmount',
  totalAmount: 'amount.primaryAmount', // Alias for amount
  // Only valid in single-product focus mode, where the `focusItem` projection
  // (below) surfaces the matched line's own unit price / quantity. Guarded so a
  // request without a single categoryId falls back to date (see the handler).
  itemUnitPrice: 'focusItem.unitAmount',
  itemQuantity: 'focusItem.quantity',
}

function getSortField(sortBy: string): string {
  return ownValue(SORT_FIELDS, sortBy) ?? 'date'
}

/**
 * Builds a name filter that prefers an exact, index-backed `$in`.
 *
 * `filter_data` — the source for /api/contracts/filters, and therefore for
 * every value the UI sends back — stores full, exact names. Matching those
 * exactly lets Mongo use `buyer.name_1` / `awards.suppliers.name_1` directly.
 *
 * Partial matching is opt-in via a `*` wildcard rather than implicit, because
 * an implicit case-insensitive regex can never use the index and would turn
 * every buyer filter into a 2.1M-document scan. `foo*` anchors at the start;
 * `*foo` matches anywhere (slowest — no index).
 *
 * Every pattern is escaped through `safeRegex`/`searchPattern`, so a hostile
 * value like `(a+)+$` becomes a literal instead of a ReDoS against an
 * unauthenticated endpoint.
 */
function nameFilter(field: string, values: string[]): Record<string, unknown> | null {
  const { exact, partial } = splitNames(values)
  const clauses: Record<string, unknown>[] = []
  if (exact.length) clauses.push({ [field]: { $in: exact } })
  if (partial.length) clauses.push({ [field]: { $in: partial } })

  if (!clauses.length) return null
  return clauses.length === 1 ? clauses[0]! : { $or: clauses }
}

/** Separa los nombres exactos de los que traen `*`, ya convertidos en patrón. */
export function splitNames(values: string[]): { exact: string[], partial: RegExp[] } {
  const exact: string[] = []
  const partial: RegExp[] = []

  for (const v of values) {
    if (v.includes('*')) {
      const bare = v.replace(/\*/g, '').trim()
      if (!bare) continue
      // `foo*` -> anchored prefix; `*foo` / `*foo*` -> contains.
      partial.push(v.startsWith('*') ? safeRegex(bare) : new RegExp(`^${searchPattern(bare)}`, 'i'))
    }
    else {
      exact.push(v)
    }
  }

  return { exact, partial }
}

/** Wraps sibling clauses in `$or`, or returns the single clause unwrapped. */
function anyOf(clauses: Record<string, unknown>[]): Record<string, unknown> | null {
  if (!clauses.length) return null
  return clauses.length === 1 ? clauses[0]! : { $or: clauses }
}

/** Los proveedores que pide el filtro, por id y por nombre. */
export function chosenSuppliers(query: Record<string, unknown>): { ids: string[], names: string[] } {
  const raw = toNameCandidates(query.suppliers)
  // `suppliers` también acepta ids: así enlazan la ficha del proveedor y el filtro del explorador.
  const ids = [...toArray(query.supplierIds), ...raw.filter(isSupplierId)]
  return {
    // Un RUT sin prefijo busca todas sus grafías. Un id completo busca sólo ese registro.
    ids: ids.flatMap(id => /^\d{12}$/.test(id) ? awardIdsForRut(id) : [id]),
    names: raw.filter(s => !isSupplierId(s)),
  }
}

export interface ContractFilters {
  /** `$and` clauses. Composed with `$and` rather than merged into one object
   *  so that two filters both needing `$or` cannot clobber each other. */
  and: Record<string, unknown>[]
  /** The `$text` clause, which MongoDB requires in the FIRST `$match` stage. */
  text: Record<string, unknown> | null
  /** Sanitised full search phrase, used for the regex refinement pass. */
  searchPhrase: string | null
  /** The clause of `and` that re-checks the phrase. `applySearchPlan` may replace it. */
  searchClause: Record<string, unknown> | null
  /** La frase se busca como texto aunque nombre a un organismo: va entre comillas, o ya hay un organismo elegido. */
  searchLiteral: boolean
  /** True when any filter at all narrows the collection. */
  hasFilters: boolean
}

/**
 * Translates public query params into MongoDB clauses.
 *
 * Exported so that `stats.get.ts` derives the *identical* match from the
 * *identical* params — if the two ever drifted, the result-summary strip
 * would describe a different set of contracts than the list below it.
 * (Natural home is `server/utils/`; kept here while that file is owned by
 * a parallel change.)
 */
export function buildContractFilters(query: Record<string, unknown>): ContractFilters {
  const and: Record<string, unknown>[] = []

  // --- Full-text search -----------------------------------------------------
  // Hybrid strategy: the text index narrows the candidate set on ONE word,
  // then a regex re-checks the full phrase. `default_language` is 'none' on
  // this index, so words are matched without stemming. The longest word is the
  // default because it is usually the rarest; a request that can count first
  // replaces it through `applySearchPlan`.
  const searchPhrase = sanitizeSearch(query.search)
  const hasBuyer = Boolean(ownValue(query, 'buyers') || ownValue(query, 'buyerIds'))
  const searchClause = searchPhrase
    ? phraseClause(searchPhrase, [
        ...(hasBuyer ? ['buyer.name' as const] : []),
        ...(ownValue(query, 'suppliers') || ownValue(query, 'supplierIds') ? ['awards.suppliers.name' as const] : []),
      ])
    : null
  let text: Record<string, unknown> | null = null

  if (searchPhrase && searchClause) {
    const longestWord = searchWords(searchPhrase)[0]
    // A phrase with no letter or digit («(((», an emoji) matches nothing.
    // Saying so costs nothing; scanning 2.2M documents to find out timed out.
    if (longestWord) text = wordClause(longestWord)
    else and.push({ _id: { $in: [] } })

    and.push(searchClause)
  }

  // --- Year (indexed: sourceYear_1, sourceYear_1_date_-1) -------------------
  // `sourceYear` is the reliable year field. `date` is a real BSON Date here
  // (a migration already converted it), so no $dateFromString is needed.
  const year = numberParam(query, 'year')
  const yearFrom = numberParam(query, 'yearFrom')
  const yearTo = numberParam(query, 'yearTo')

  if (year !== null) {
    and.push({ sourceYear: year })
  }
  else if (yearFrom !== null || yearTo !== null) {
    const range: Record<string, number> = {}
    if (yearFrom !== null) range.$gte = yearFrom
    if (yearTo !== null) range.$lte = yearTo
    and.push({ sourceYear: range })
  }

  // --- Status (indexed, but null on ~94% of documents) ----------------------
  // Supported, but deliberately never used to lead an index hint.
  const status = toArray(query.status)
  if (status.length) and.push({ 'tender.status': { $in: status } })

  // --- Procurement method ---------------------------------------------------
  // `procurementMethod` is the English OCDS enum (open/direct/limited).
  const procurementMethod = toArray(query.procurementMethod)
  if (procurementMethod.length) and.push({ 'tender.procurementMethod': { $in: procurementMethod } })

  // `procurementMethodDetails` holds the real Uruguayan procedure names users
  // actually search by ("Compra Directa", "Licitación Abreviada", ...). Exact
  // `$in` only — these are a closed set of ~4 values, so regex buys nothing
  // and would only cost a scan.
  const procurementMethodDetails = toArray(query.procurementMethodDetails)
  if (procurementMethodDetails.length) {
    and.push({ 'tender.procurementMethodDetails': { $in: procurementMethodDetails } })
  }

  // --- Buyers (by name and/or id) -------------------------------------------
  // Both params narrow the same concept ("which buyer"), so they OR together
  // and enter `and` as a single clause — this is what stops one filter's `$or`
  // from overwriting another's.
  // `buyers` también acepta ids: es el valor que `/api/contracts/filters` da para una oficina con un
  // nombre que comparten varios ministerios.
  const buyerClauses: Record<string, unknown>[] = []
  const rawBuyers = toNameCandidates(query.buyers)
  const buyerNameFilter = nameFilter('buyer.name', rawBuyers.filter(b => !isOrganismId(b)))
  if (buyerNameFilter) buyerClauses.push(buyerNameFilter)

  const buyerIds = [...toArray(query.buyerIds), ...rawBuyers.filter(isOrganismId)]
  if (buyerIds.length) buyerClauses.push({ 'buyer.id': { $in: buyerIds } })

  const buyerClause = anyOf(buyerClauses)
  if (buyerClause) and.push(buyerClause)

  // --- Suppliers (by name and/or id) ----------------------------------------
  const supplierClauses: Record<string, unknown>[] = []
  const suppliers = chosenSuppliers(query)
  const supplierNameFilter = nameFilter('awards.suppliers.name', suppliers.names)
  if (supplierNameFilter) supplierClauses.push(supplierNameFilter)
  if (suppliers.ids.length) supplierClauses.push({ 'awards.suppliers.id': { $in: suppliers.ids } })

  const supplierClause = anyOf(supplierClauses)
  if (supplierClause) and.push(supplierClause)

  // --- Amount (indexed: amount.primaryAmount_1) -----------------------------
  // Pre-normalised to UYU at ingest, so one range works across currencies.
  const amountFrom = numberParam(query, 'amountFrom')
  const amountTo = numberParam(query, 'amountTo')
  if (amountFrom !== null || amountTo !== null) {
    const range: Record<string, number> = {}
    if (amountFrom !== null) range.$gte = amountFrom
    if (amountTo !== null) range.$lte = amountTo
    and.push({ 'amount.primaryAmount': range })
  }

  if (query.hasAmount === 'true' || query.hasAmount === true) {
    and.push({ 'amount.hasAmounts': true })
  }

  // --- Currency (indexed: amount.currencies_1) ------------------------------
  const currency = toArray(query.currency).map(c => c.toUpperCase())
  if (currency.length) and.push({ 'amount.currencies': { $in: currency } })

  // --- Category (by free-text description) -----------------------------------
  // Maps to the award item classification description, backed by
  // `awards.items.classification.description_1_date_-1`. Any `*` pattern
  // reads the whole index: it ignores case.
  // Prefer `categoryId` below wherever the exact catalogue code is known — the
  // description is unnormalised and many-to-many with codes. Its frequent
  // commas are no longer a hazard: they are escaped in the param and, for links
  // written before that, recovered by `toNameCandidates`.
  const categoryFilter = nameFilter('awards.items.classification.description', toNameCandidates(query.category))
  if (categoryFilter) and.push(categoryFilter)

  // --- Category by catalogue code (classification.id) ------------------------
  // The canonical product key: exact, comma-safe, and index-backed by
  // `awards.items.classification.id_1_date_-1` (see scripts/ensure-indexes.ts).
  // This is what the product pages and the price-reference "comparables" link
  // use, so a code like "8172" selects exactly the population its baseline was
  // computed from — unlike the description, which is many-to-many with codes.
  const categoryIds = toArray(query.categoryId)
  if (categoryIds.length) and.push({ 'awards.items.classification.id': { $in: categoryIds } })

  // --- Minimum item count ---------------------------------------------------
  const minItems = numberParam(query, 'minItems')
  if (minItems !== null && minItems > 0) and.push({ 'amount.totalItems': { $gte: minItems } })

  // --- Lifecycle stage ------------------------------------------------------
  // One OCID spans several releases: llamado -> aclaraciones -> adjudicación.
  // Only `award`/`awardUpdate` carry money, so a default sort by date leads
  // with `tenderUpdate` rows that have no supplier and no amount — which reads
  // as missing data. Letting callers filter the stage is the fix; we do not
  // silently exclude anything.
  const tag = toArray(query.tag)
  if (tag.length) and.push({ tag: { $in: tag } })

  // El procedimiento y el estado no existen en las adjudicaciones. Sin este corte Mongo tardaba 15 s
  // en recorrer 1,4 M de adjudicaciones para contestar lo mismo.
  const tenderOnly = status.length || procurementMethod.length || procurementMethodDetails.length
  if (tenderOnly && excludesTenderStages(tag)) and.push({ _id: { $in: [] } })

  // --- Gasto reiterado ------------------------------------------------------
  // La compra que lleva un documento de reiteración es la que el Tribunal de Cuentas observó
  // y el organismo autorizó igual. El documento es la prueba: existe sólo cuando hubo
  // observación.
  //
  // Es un filtro y no una ficha aparte porque compone: `buyers` + esto da las compras
  // reiteradas DE UN organismo, que es un conjunto acotado. Sin él, una ficha por organismo
  // tendría que preguntar por el padrón entero del organismo, y eso es su contabilidad, no
  // el caso.
  if (query.hasReiteracion === true || query.hasReiteracion === 'true' || query.hasReiteracion === '1') {
    and.push({ 'awards.documents.documentType': 'reiteracionGasto' })
  }

  // --- OCID exacto ----------------------------------------------------------
  // Para cuando una ficha habla de UNA compra concreta. `search` no sirve: el buscador
  // re-chequea la frase completa contra títulos, objetos y nombres, y el id de la compra no
  // vive en ninguno de esos campos, así que devuelve cero. `ocid` sí tiene índice propio
  // (`ocid_1`), y una consulta exacta resuelve en unos 175ms.
  const ocids = toArray(query.ocids)
  if (ocids.length) and.push({ ocid: { $in: ocids } })

  return {
    and,
    text,
    searchPhrase,
    searchClause,
    searchLiteral: hasBuyer || isQuoted(query.search),
    hasFilters: and.length > 0 || text !== null,
  }
}

/** How long a walk may take before the text index takes over. «servicio» needs 1.5 s. */
const WALK_MAX_TIME_MS = 2500

/** Sort fields whose index can lead the read, so a common word needs no `$text`. */
const WALKABLE_SORTS = new Set(['date', 'sourceYear', 'amount.primaryAmount', 'buyer.name'])

/** Cuánto se busca la frase entera antes de aceptar las palabras separadas. */
const PHRASE_PROBE_MS = { walk: 2000, text: 4000 }

/** Una página. Una frase de palabras comunes que aparece menos veces no llena la lista a tiempo. */
const ENOUGH_ROWS = 25

/** La decisión vale para la lista, el resumen y todas las páginas: por eso se comparte. */
const phraseIsRare = createSharedCache<boolean>({
  prefix: 'search-phrase-is-rare:v1',
  freshMs: 24 * 60 * 60 * 1000,
  keepMs: 7 * 24 * 60 * 60 * 1000,
  store: () => useStorage('apiCache'),
})

/**
 * Si conviene buscar las palabras por separado.
 *
 * El 24-12-2026 «guantes maciel» daba 0 y «servicio limpieza» tardaba 9,7 s para no mostrar nada:
 * ninguna compra dice esas palabras corridas. La frase sigue mandando cuando aparece, porque hay
 * investigaciones que enlazan a una búsqueda y publican su cifra.
 *
 * Una frase de palabras comunes que no llena una página a tiempo cuenta como rara. Con una palabra
 * rara, un corte por tiempo es sólo Mongo ocupado: queda la frase y la decisión no se guarda.
 */
async function needsEveryWord(phrase: string, clause: Record<string, unknown>, plan: Exclude<SearchPlan, { kind: 'none' }>): Promise<boolean> {
  const isWalk = plan.kind === 'walk'
  const enough = isWalk ? ENOUGH_ROWS : 1
  try {
    const { data } = await phraseIsRare(phrase.toLowerCase(), async () => {
      const found = await ReleaseModel
        .countDocuments({ ...wordClause(plan.word), $and: [clause] }, { limit: enough, maxTimeMS: PHRASE_PROBE_MS[plan.kind] })
        .then(n => n, (error: unknown) => {
          if (isWalk && isTimeLimitError(error)) return 0
          throw error
        })
      return found < enough
    })
    return data
  }
  catch (error) {
    if (isTimeLimitError(error)) return false
    throw error
  }
}

/**
 * Las compras que llevan ese número de procedimiento, con su adjudicación, o null si no hay ninguna.
 * Un corte por tiempo también es null: el explorador sigue con la búsqueda por palabras.
 */
async function procedureClause(phrase: string): Promise<Record<string, unknown> | null> {
  const titles = procedureTitles(phrase)
  if (!titles) return null
  try {
    const ocids = await ReleaseModel.distinct('ocid', { 'tender.title': { $in: titles } }).maxTimeMS(1500)
    return ocids.length ? { ocid: { $in: ocids } } : null
  }
  catch (error) {
    if (isTimeLimitError(error)) return null
    throw error
  }
}

interface AppliedPlan {
  /** The word to fall back to when the search walks the sort index. Null when an index leads. */
  walkWord: string | null
  /** The match now asks for every word instead of the phrase. */
  everyWord: boolean
  /** La frase nombra a este organismo: la lista son sus compras. */
  organism: NamedOrganism | null
}

/** Replaces the default text clause with the plan that fits THIS phrase. An exact index leaves `text` null. */
export async function applySearchPlan(filters: ContractFilters, sortField: string): Promise<AppliedPlan> {
  const asIs: AppliedPlan = { walkWord: null, everyWord: false, organism: null }
  if (!filters.text || !filters.searchPhrase || !filters.searchClause) return asIs

  // A purchase number or a RUT that exists IS the answer; its own index finds it in 2 ms.
  const identifier = identifierClause(filters.searchPhrase)
  if (identifier && await ReleaseModel.exists(identifier)) {
    filters.text = null
    filters.and.push(identifier)
    return asIs
  }

  const procedure = await procedureClause(filters.searchPhrase)
  if (procedure) {
    filters.text = null
    filters.and = filters.and.map(clause => clause === filters.searchClause ? procedure : clause)
    return asIs
  }

  const organism = filters.searchLiteral ? null : await organismClause(filters.searchPhrase)
  if (organism) {
    filters.text = null
    filters.and = filters.and.map(clause => clause === filters.searchClause ? organism.clause : clause)
    return { ...asIs, organism: organism.named }
  }

  const plan = await planSearch(filters.searchPhrase, word =>
    ReleaseModel
      .countDocuments(wordClause(word), { limit: COMMON_WORD_LIMIT + 1, maxTimeMS: 1500 })
      .then(n => n, () => null))
  if (plan.kind === 'none') return asIs

  const relaxed = everyWordClause(filters.searchPhrase)
  const everyWord = relaxed !== null && await needsEveryWord(filters.searchPhrase, filters.searchClause, plan)
  if (everyWord) filters.and = filters.and.map(clause => clause === filters.searchClause ? relaxed : clause)

  const walk = plan.kind === 'walk' && WALKABLE_SORTS.has(sortField)
  filters.text = walk ? null : wordClause(plan.word)
  return { walkWord: walk ? plan.word : null, everyWord, organism: null }
}

/** Assembles the `$match` document (text clause first) for count/aggregate. */
export function toMatchDocument(filters: ContractFilters): Record<string, unknown> {
  const match: Record<string, unknown> = {}
  if (filters.text) Object.assign(match, filters.text)
  if (filters.and.length) match.$and = planClauses(filters.and)
  return match
}

/**
 * Counts matching documents without ever letting the count hang the request.
 *
 * - No filters at all -> `estimatedDocumentCount` reads collection metadata
 *   (~175ms) instead of scanning 2.1M documents.
 * - Otherwise -> a real count capped at 10001, so the worst case is bounded
 *   work rather than a full scan. `total > 10000` reports as capped and the
 *   UI shows "10,000+".
 * - On timeout/error -> null, and the caller falls back to `hasMore`.
 */
async function countContracts(
  filters: ContractFilters,
  match: Record<string, unknown>,
  skip = false,
  maxTimeMS = 4000,
): Promise<{ total: number | null, totalIsCapped: boolean }> {
  // `count=false` — for callers that render a fixed-size teaser and never
  // paginate. With a non-selective filter like `tag` in the match, the
  // count stops being an index-only COUNT_SCAN and starts fetching up to
  // 10001 whole releases, which is more work than the rows themselves.
  if (skip) return { total: null, totalIsCapped: false }

  try {
    if (!filters.hasFilters) {
      return { total: await ReleaseModel.estimatedDocumentCount(), totalIsCapped: false }
    }

    const total = await ReleaseModel.countDocuments(match, { maxTimeMS, limit: 10001 })
    return { total, totalIsCapped: total > 10000 }
  }
  catch (error) {
    // A slow count must degrade the pagination hint, not the whole response.
    console.warn('[contracts] count failed, falling back to hasMore:', (error as Error).message)
    return { total: null, totalIsCapped: false }
  }
}

export default defineEventHandler(async (event) => {
  const startTime = Date.now()

  // Rate limiting is handled once, correctly, by server/middleware/rateLimit.ts
  // (real client IP, and never throttling internal SSR render traffic). The
  // previous inline limiter here keyed on socket.remoteAddress — the shared
  // proxy IP behind Cloudflare — so it throttled every visitor as one client
  // and 429'd our own SSR fetches. Removed in favour of the single source.

  try {
    await connectToDatabase()

    if (mongoose.connection.readyState !== 1) {
      throw new Error('Database connection not ready')
    }

    const query = getQuery(event)

    const limit = toInt(query.limit, 25, 1, 50)
    const page = toInt(query.page, 1, 1, Number.MAX_SAFE_INTEGER)

    // Deep pagination forces Mongo to walk every skipped document; cap it.
    const maxPage = 100
    if (page > maxPage) {
      throw createError({
        statusCode: 400,
        statusMessage: `Page number too high. Maximum allowed page is ${maxPage}`,
      })
    }

    const sortBy = typeof query.sortBy === 'string' ? query.sortBy : 'date'
    const sortOrder = query.sortOrder === 'asc' ? 'asc' : 'desc'

    const filters = buildContractFilters(query)

    // Single-product focus: when the user filtered to EXACTLY one catalogue
    // code, surface that line's own specifics (its description, quantity, unit
    // price) so the table can show and sort by them. With zero or several codes
    // there is no single "matched item", so this is skipped entirely and the
    // explorer behaves exactly as before.
    const focusCode = (() => {
      const ids = toArray(query.categoryId)
      return ids.length === 1 ? ids[0]! : null
    })()

    // The item-price/qty sorts read the `focusItem` projection, which only
    // exists in single-product focus mode. Without it, fall back to date so the
    // request never sorts on a missing field.
    const sortField = ((sortBy === 'itemUnitPrice' || sortBy === 'itemQuantity') && !focusCode)
      ? 'date'
      : getSortField(sortBy)
    const sortDirection = sortOrder === 'desc' ? -1 : 1

    // The score only exists on the text index, so relevance never walks. An exact index (a purchase
    // number, a RUT, an organism) leaves no `$text`, and Mongo rejects `textScore` without it.
    const { walkWord, everyWord, organism } = await applySearchPlan(filters, sortBy === 'relevance' ? 'relevance' : sortField)
    const sortByRelevance = sortBy === 'relevance' && filters.text !== null
    const match = toMatchDocument(filters)

    const pipeline: PipelineStage[] = []

    // MongoDB requires $text in the first stage; the rest of the match follows.
    if (filters.text) {
      pipeline.push({ $match: filters.text })
      if (filters.and.length) pipeline.push({ $match: { $and: planClauses(filters.and) } })
    }
    else if (filters.and.length) {
      pipeline.push({ $match: { $and: planClauses(filters.and) } })
    }

    if (focusCode) {
      pipeline.push({
        $addFields: {
          // ocid without its `ocds-<prefix>-` head — the gov id_compra, used to
          // batch-fetch the scraped características for this page of rows.
          compraId: {
            $let: {
              vars: { parts: { $split: ['$ocid', '-'] } },
              in: {
                $reduce: {
                  input: { $slice: ['$$parts', 2, { $size: '$$parts' }] },
                  initialValue: '',
                  in: { $cond: [{ $eq: ['$$value', ''] }, '$$this', { $concat: ['$$value', '-', '$$this'] }] },
                },
              },
            },
          },
          focusItem: {
            $let: {
              vars: {
                matched: {
                  $first: {
                    $filter: {
                      input: {
                        $reduce: {
                          input: { $ifNull: ['$awards', []] },
                          initialValue: [],
                          in: { $concatArrays: ['$$value', { $ifNull: ['$$this.items', []] }] },
                        },
                      },
                      cond: { $eq: ['$$this.classification.id', focusCode] },
                    },
                  },
                },
              },
              in: {
                $cond: [
                  { $eq: ['$$matched', null] },
                  null,
                  {
                    nro: { $convert: { input: { $arrayElemAt: [{ $split: [{ $ifNull: [{ $toString: '$$matched.id' }, ''] }, '-'] }, 0] }, to: 'int', onError: null, onNull: null } },
                    description: { $ifNull: ['$$matched.classification.description', ''] },
                    quantity: '$$matched.quantity',
                    unitName: '$$matched.unit.name',
                    unitAmount: '$$matched.unit.value.amount',
                    currency: '$$matched.unit.value.currency',
                    lineAmount: {
                      $cond: [
                        { $and: [{ $ne: ['$$matched.quantity', null] }, { $ne: ['$$matched.unit.value.amount', null] }] },
                        { $multiply: ['$$matched.quantity', '$$matched.unit.value.amount'] },
                        null,
                      ],
                    },
                  },
                ],
              },
            },
          },
        },
      })
    }

    if (sortByRelevance) {
      pipeline.push({ $addFields: { textScore: { $meta: 'textScore' } } })
      pipeline.push({ $sort: { textScore: -1, date: -1 } })
    }
    else {
      pipeline.push({ $sort: { [sortField]: sortDirection } })
    }

    const skip = (page - 1) * limit
    pipeline.push({ $skip: skip })
    pipeline.push({ $limit: limit })

    // `slim=true` — the fields a compact contract row needs, and nothing
    // else. A release carries every award line with its unit, quantity and
    // classification; a related-contracts teaser shows a title, a date, a
    // supplier and an amount. Without this the whole payload is serialised
    // into the SSR page for rows that never display it.
    if (query.slim === 'true') {
      pipeline.push({
        $project: {
          'id': 1,
          'ocid': 1,
          'date': 1,
          'sourceYear': 1,
          'tag': 1,
          'buyer.id': 1,
          'buyer.name': 1,
          'tender.id': 1,
          'tender.title': 1,
          'tender.description': 1,
          'tender.procurementMethodDetails': 1,
          'awards.suppliers.id': 1,
          'awards.suppliers.name': 1,
          // `contractTitle` falls back through the item descriptions when
          // the tender has no title of its own, so the row would be
          // unnamed without these two.
          'awards.items.description': 1,
          'awards.items.classification.description': 1,
          'amount.primaryAmount': 1,
          'amount.primaryCurrency': 1,
          'amount.currencies': 1,
          'amount.hasAmounts': 1,
          'amount.totalItems': 1,
          // No-ops unless single-product focus mode added them above.
          'compraId': 1,
          'focusItem': 1,
        },
      })
    }

    const aggregationOptions: Record<string, unknown> = {
      allowDiskUse: false, // Keep queries in memory; fail fast rather than thrash.
      maxTimeMS: walkWord ? WALK_MAX_TIME_MS : filters.searchPhrase ? 8000 : 15000,
    }

    // Hints are deliberately near-absent:
    //  - MongoDB rejects a hint combined with $text.
    //  - A hint must name an index that exists. The previous `{ sourceYear: -1 }`
    //    hint matched no index (only `sourceYear_1` exists) and errored.
    //  - Hinting `{ date: -1 }` while a year filter is active is actively
    //    harmful: it walks the whole date index instead of using the
    //    `sourceYear_1_date_-1` compound index the planner would pick.
    // So hint only the one case where it is provably right, and otherwise
    // trust the planner.
    if (!filters.text && !filters.and.length && sortField === 'date') {
      aggregationOptions.hint = { date: -1 }
    }

    // A search too broad for the time budget is a normal state of this
    // collection, not a server error. The answer says so and the explorer asks
    // for one more word; a 500 read as a broken site.
    let searchTimedOut = false
    const readPage = async () => {
      try {
        return await ReleaseModel.aggregate(pipeline, aggregationOptions)
      }
      catch (error) {
        // Common words in a rare phrase («intendencia de servicio»): the walk
        // does not meet 25 matches soon. The text index bounds what is left.
        if (!walkWord || !isTimeLimitError(error)) throw error
        return ReleaseModel.aggregate(
          [{ $match: wordClause(walkWord) }, ...pipeline] as PipelineStage[],
          { allowDiskUse: false, maxTimeMS: 6000 },
        )
      }
    }
    const [rawContracts, { total, totalIsCapped }] = await Promise.all([
      readPage().catch((error: unknown) => {
        if (!filters.searchPhrase || !isTimeLimitError(error)) throw error
        searchTimedOut = true
        return []
      }),
      // Counting a common word walks far past the page itself: give it less.
      countContracts(filters, match, query.count === 'false', walkWord ? 1500 : 4000),
    ])

    // `sourceUrl` is derived, not stored — see server/utils/query.ts.
    const contracts = rawContracts.map(doc => ({
      ...doc,
      // Keyed on ocid: `id` points at a different contract on
      // adjustment/cancellation records. See utils/query.ts#sourceUrl.
      sourceUrl: sourceUrl(doc.ocid),
    }))

    const hasMore = total !== null
      ? skip + contracts.length < total
      : contracts.length === limit

    const estimatedTotalPages = total !== null
      ? Math.max(1, Math.ceil(total / limit))
      : (hasMore ? page + 1 : page)

    return {
      success: true,
      data: {
        contracts,
        pagination: {
          page,
          limit,
          total,
          totalIsCapped,
          hasMore,
          estimatedTotalPages,
          currentCount: contracts.length,
        },
        meta: {
          searchPerformed: filters.searchPhrase !== null,
          searchTimedOut,
          /** La lista exige todas las palabras, juntas o no: la frase entera casi no aparece. */
          searchEveryWord: everyWord,
          /** La búsqueda nombra a este organismo y la lista son sus compras. Entre comillas se busca el texto. */
          searchOrganism: organism,
          filtersApplied: filters.hasFilters,
          sortBy: sortByRelevance ? 'relevance' : sortBy,
          sortOrder,
          executionTimeMs: Date.now() - startTime,
        },
      },
    }
  }
  catch (error) {
    if ((error as { statusCode?: number }).statusCode) throw error

    console.error('Error fetching contracts:', error)
    throw createError({
      // Un corte por tiempo pasa solo: 503 le pide al rastreador que vuelva.
      statusCode: isTimeLimitError(error) ? 503 : 500,
      cause: error,
      statusMessage: 'Failed to fetch contracts',
    })
  }
})
