<script setup lang="ts">
import { organismLabel } from '#shared/organism-body'
import { excludesTenderStages, stagesForTenderFilter } from '#shared/utils/release-stages'
import { supplierPath } from '#shared/utils/supplier-path'
import { collapseSplitValues, encodeQueryList, parseQueryList } from '#shared/utils/query-list'
import type { FilterState } from '~/components/FilterRail.vue'

const { t } = useI18n()
const localePath = useLocalePath()
const route = useRoute()
const router = useRouter()
const { track } = useAnalytics()

// ---- Filter state lives in the URL --------------------------------
// A filtered view is the thing people share with a journalist or paste
// into a message. Keeping state in the query string makes every view
// linkable, reloadable and back-button-able for free.
//
// Values are comma-separated and may themselves contain a comma — organism and
// article names routinely do ("Administración Nacional de Combustible, Alcohol
// y Portland"). The separator is escaped inside each value, here and
// wherever a link writes one of these params; see shared/utils/query-list.ts.
const parseList = (v: unknown): string[] => parseQueryList(v)
function parseNum(v: unknown): number | null {
  const n = Number(v)
  return v !== undefined && v !== '' && Number.isFinite(n) ? n : null
}

/**
 * The explorer opens on awards.
 *
 * One OCID emits a release per lifecycle step, and the newest are always
 * `tenderUpdate` clarifications — no supplier, no items, no amount. Left
 * unfiltered and sorted by date, the landing view is a wall of "$ 0"
 * rows, which reads as broken data rather than as the tender paperwork
 * it is. "Contrato" means the award to a citizen, so that is the default.
 * Nothing is hidden: every other stage is one chip away in the rail.
 */
const DEFAULT_TAGS = ['award']

function fromRoute(): FilterState {
  const q = route.query
  const byTenderData = Boolean(q.procurementMethodDetails || q.status)
  return {
    search: queryText(q.search),
    // `tag=` (explicitly empty) means "all stages" and must survive a
    // reload; a missing param means the reader hasn't chosen yet. The default
    // widens for a filter that awards never carry, or the list is always empty.
    tag: q.tag === undefined ? (byTenderData ? stagesForTenderFilter(DEFAULT_TAGS) : [...DEFAULT_TAGS]) : parseList(q.tag),
    buyers: parseList(q.buyers),
    suppliers: parseList(q.suppliers),
    // Catalogue article ("PIGMENTO"). No rail control of its own — it
    // arrives via links like the detail page's "ver comparables" — but
    // it must survive the round-trip through this state or the link
    // would silently show ALL contracts as if they were comparables.
    category: parseList(q.category),
    // The catalogue code the "ver comparables" link filters by. Read it or the
    // link silently shows every award as if it were a comparable.
    categoryId: parseList(q.categoryId),
    // Buyer id ("98-1") — arrives from the Intendencias/organism analytics links,
    // where the buyer is known by its stable id. No rail control; read it or the
    // per-intendencia link would show every award instead of that buyer's.
    buyerIds: parseList(q.buyerIds),
    procurementMethodDetails: parseList(q.procurementMethodDetails),
    status: parseList(q.status),
    currency: parseList(q.currency),
    yearFrom: parseNum(q.yearFrom) ?? parseNum(q.year),
    yearTo: parseNum(q.yearTo) ?? parseNum(q.year),
    amountFrom: parseNum(q.amountFrom),
    amountTo: parseNum(q.amountTo),
    hasAmount: q.hasAmount === 'true',
    hasReiteracion: q.hasReiteracion === 'true',
    ocids: parseList(q.ocids),
  }
}

const filters = ref<FilterState>(fromRoute())
const page = ref(pageFromQuery(route.query.page))
const sort = ref(queryText(route.query.sort, 'dateDesc'))

const SORTS: Record<string, { sortBy: string, sortOrder: string }> = {
  dateDesc: { sortBy: 'date', sortOrder: 'desc' },
  dateAsc: { sortBy: 'date', sortOrder: 'asc' },
  amountDesc: { sortBy: 'amount', sortOrder: 'desc' },
  amountAsc: { sortBy: 'amount', sortOrder: 'asc' },
  relevance: { sortBy: 'relevance', sortOrder: 'desc' },
  // Only meaningful in single-product focus mode; the server projects
  // `focusItem` and falls back to date when there is no single categoryId.
  itemPriceDesc: { sortBy: 'itemUnitPrice', sortOrder: 'desc' },
  itemPriceAsc: { sortBy: 'itemUnitPrice', sortOrder: 'asc' },
  itemQtyDesc: { sortBy: 'itemQuantity', sortOrder: 'desc' },
  itemQtyAsc: { sortBy: 'itemQuantity', sortOrder: 'asc' },
}

const PRODUCT_SORTS = ['itemPriceDesc', 'itemPriceAsc', 'itemQtyDesc', 'itemQtyAsc']

/** Exactly one catalogue code filtered → the table shows that line's specifics. */
const focusCode = computed(() => filters.value.categoryId.length === 1 ? filters.value.categoryId[0]! : null)

// Leaving focus mode (or picking several products) invalidates a product sort.
watch(focusCode, (v) => {
  if (!v && PRODUCT_SORTS.includes(sort.value)) sort.value = 'dateDesc'
})

const activeCount = computed(() => {
  const f = filters.value
  // `tag` defaults to `['award']` when the URL carries no `tag` param at
  // all (see fromRoute() above) — that's the bare explorer's baseline view,
  // not a filter the reader applied. Counting it here marked the page's own
  // default landing state as "filtered" and therefore noindex, making the
  // main /contracts explorer permanently unindexable. Only an EXPLICIT
  // `tag` param in the URL counts as active.
  const tagActive = route.query.tag !== undefined ? f.tag.length : 0
  return [
    f.search, tagActive, f.buyers.length, f.buyerIds.length, f.suppliers.length, f.category.length, f.categoryId.length,
    f.procurementMethodDetails.length,
    f.status.length, f.currency.length, f.yearFrom, f.yearTo,
    f.amountFrom, f.amountTo, f.hasAmount || null, f.hasReiteracion || null, f.ocids.length,
  ].filter(Boolean).length
})

/** Which facet KEYS are on — never the values behind them: the event describes
 *  the shape of a query, not what someone was looking for. */
const activeFacets = computed(() => {
  const f = filters.value
  const on: string[] = []
  if (f.search) on.push('search')
  if (f.tag.length) on.push('tag')
  if (f.buyers.length || f.buyerIds.length) on.push('buyer')
  if (f.suppliers.length) on.push('supplier')
  if (f.category.length || f.categoryId.length) on.push('product')
  if (f.procurementMethodDetails.length) on.push('method')
  if (f.status.length) on.push('status')
  if (f.currency.length) on.push('currency')
  if (f.yearFrom || f.yearTo) on.push('year')
  if (f.amountFrom !== null || f.amountTo !== null) on.push('amount')
  if (f.hasAmount) on.push('has_amount')
  if (f.hasReiteracion || f.ocids.length) on.push('linked')
  return on
})

/** Hay un filtro que acota. La etapa sola no alcanza: la portada ya filtra adjudicaciones. */
const narrowed = computed(() => activeFacets.value.some(f => f !== 'tag'))

/** The params both /contracts and /contracts/stats accept. */
const apiQueryNow = computed(() => {
  const f = filters.value
  const q: Record<string, unknown> = {}
  if (f.search) q.search = f.search
  if (f.tag.length) q.tag = encodeQueryList(f.tag)
  if (f.buyers.length) q.buyers = encodeQueryList(f.buyers)
  if (f.buyerIds.length) q.buyerIds = encodeQueryList(f.buyerIds)
  if (f.suppliers.length) q.suppliers = encodeQueryList(f.suppliers)
  if (f.category.length) q.category = encodeQueryList(f.category)
  if (f.categoryId.length) q.categoryId = encodeQueryList(f.categoryId)
  if (f.procurementMethodDetails.length) q.procurementMethodDetails = encodeQueryList(f.procurementMethodDetails)
  if (f.status.length) q.status = encodeQueryList(f.status)
  if (f.currency.length) q.currency = encodeQueryList(f.currency)
  if (f.yearFrom) q.yearFrom = f.yearFrom
  if (f.yearTo) q.yearTo = f.yearTo
  if (f.amountFrom !== null) q.amountFrom = f.amountFrom
  if (f.amountTo !== null) q.amountTo = f.amountTo
  if (f.hasAmount) q.hasAmount = 'true'
  if (f.hasReiteracion) q.hasReiteracion = 'true'
  if (f.ocids.length) q.ocids = encodeQueryList(f.ocids)
  return q
})

/**
 * Debounced before it reaches the network.
 *
 * The search box and the amount fields are free-text, and every
 * keystroke used to fire BOTH `/api/contracts` and
 * `/api/contracts/stats`. Typing "tomografo" issued 18 requests — each a
 * text search or aggregation over 2.2M documents — which stalled the
 * server, tripped the 30/min rate limiter, and froze the page. The
 * discrete controls (chips, selects) pay 300ms they don't need; that is
 * imperceptible and not worth two code paths.
 */
const apiQuery = refDebounced(apiQueryNow, 300)

const listQuery = computed(() => ({
  ...apiQuery.value,
  page: page.value,
  limit: 25,
  ...(SORTS[sort.value] ?? SORTS.dateDesc),
}))

// Reset to page 1 whenever the filter set changes — staying on page 7
// of a different result set is meaningless.
watch(filters, () => {
  page.value = 1
}, { deep: true })

/** The query string this page would write for its current state. */
function urlQueryNow(): Record<string, string> {
  const q: Record<string, string> = {}
  for (const [k, v] of Object.entries(apiQuery.value)) q[k] = String(v)
  // `tag` is always written, including as an empty string, so that
  // "show me every stage" survives a reload instead of snapping back to
  // the award default.
  q.tag = encodeQueryList(filters.value.tag)
  if (page.value > 1) q.page = String(page.value)
  if (sort.value !== 'dateDesc') q.sort = sort.value
  return q
}

// Push state to the URL once the query settles. Driven by the debounced
// value so the address bar reflects what was actually fetched, rather
// than lagging a keystroke behind it.
watch([apiQuery, page, sort], () => {
  router.replace({ query: urlQueryNow() })
}, { deep: true })

// One settled filter set = one event. Rides the same debounced signal as the
// URL writer above, so typing doesn't flood GA — only what actually got fetched
// does. Skips the very first fire (arriving from a link/reload isn't "applying").
let filtersTouched = false
watch(apiQuery, () => {
  if (!filtersTouched) {
    filtersTouched = true
    return
  }
  if (activeCount.value > 0) {
    track('filter_apply', { surface: 'explorer', active_count: activeCount.value, facets: activeFacets.value.join(',') })
  }
  if (filters.value.search) track('search', { search_term: filters.value.search, location: 'explorer' })
})

watch(sort, s => track('sort_change', { surface: 'explorer', sort: s }))

function sameQuery(a: Record<string, unknown>, b: Record<string, unknown>) {
  const ka = Object.keys(a).sort()
  const kb = Object.keys(b).sort()
  return ka.length === kb.length && ka.every((k, i) => k === kb[i] && String(a[k]) === String(b[k]))
}

// The top bar's search (and the browser's back button) rewrites the
// query while this page is already mounted, and setup() only runs once —
// without this, an in-place navigation changes the address bar and
// nothing else.
//
// The guard is NOT a simple state comparison: apiQuery lags filters by
// 300ms, so our own router.replace above can legitimately write a URL
// built from stale values (e.g. a sort change fires the writer while the
// search debounce is still pending). Re-importing that echo would revert
// what the user just typed. Anything identical to what we'd write right
// now is ours; only a genuinely foreign query re-imports state.
watch(() => route.query, () => {
  if (sameQuery(route.query, urlQueryNow())) return
  const next = fromRoute()
  if (JSON.stringify(next) !== JSON.stringify(filters.value)) filters.value = next
  const nextPage = pageFromQuery(route.query.page)
  if (nextPage !== page.value) page.value = nextPage
  const nextSort = queryText(route.query.sort, 'dateDesc')
  if (nextSort !== sort.value) sort.value = nextSort
})

// Relevance ordering only exists while there is a search term. If the
// term is cleared, the <option> disappears but the value would linger —
// a blank select, sorting by a score the API no longer computes.
watch(() => filters.value.search, (s) => {
  if (!s && sort.value === 'relevance') sort.value = 'dateDesc'
})

// El filtro de proveedor busca en el servidor. De la lista de 1.000 nombres sólo hacen falta los que
// llevan coma, para reparar los enlaces viejos: el resto pesaba en cada visita sin usarse.
const optionsRequest = useFetch<any>('/api/contracts/filters', {
  lazy: true,
  transform: (res: any) => ({
    data: { ...res?.data, suppliers: (res?.data?.suppliers ?? []).filter((o: { value: string }) => o.value.includes(',')) },
  }),
})
// La tabla mensual de cotizaciones del BCU, una sola vez. La vista previa la usa para mostrar un
// monto en pesos de su mes y en pesos de hoy.
const rateRequest = useFetch<any>('/api/rates', { lazy: true })
const listRequest = useFetch<any>('/api/contracts', { query: listQuery, lazy: true })
// Los totales de una búsqueda pueden tardar varios segundos y la lista no los necesita. Con texto
// buscado, el servidor manda la lista y el navegador pide los totales. Sin búsqueda la página es
// indexable: van en el HTML.
const statsRequest = useFetch<any>('/api/contracts/stats', {
  query: apiQuery,
  lazy: true,
  server: !filters.value.search,
})

// Los cuatro pedidos salen juntos. El servidor los espera a todos. `lazy` hace que el navegador abra
// la página al tocar un enlace y muestre el esqueleto. En fila, el lector miraba la página anterior
// entre 3,6 y 5,6 s, con la barra fina de carga como única señal (30-12-2026).
await Promise.all([optionsRequest, rateRequest, listRequest, statsRequest])

const { data: optionsRes, pending: optionsPending } = optionsRequest
const { data: rateRes } = rateRequest
const { data: listRes, pending, error } = listRequest
const { data: statsRes, status: statsStatus } = statsRequest

const options = computed(() => optionsRes.value?.data ?? null)

/**
 * Heals a link written before the separator was escaped.
 *
 * `?buyers=Administración Nacional de Combustible, Alcohol y Portland` parses to
 * two fragments. The API still resolves them (it also tries the unsplit value),
 * but the rail would show two chips that name no real buyer — and removing
 * either one would leave a fragment that genuinely matches nothing. So once the
 * facet list is in, any run of consecutive fragments that re-joins into a real
 * option collapses back into that one value, and the URL writer rewrites the
 * address bar in the escaped form.
 */
watch(options, (o) => {
  if (!o) return
  const patch: Partial<FilterState> = {}
  for (const key of ['buyers', 'suppliers'] as const) {
    const known = new Set<string>((o[key] ?? []).map((x: { value: string }) => String(x.value)))
    const healed = collapseSplitValues(filters.value[key], known)
    if (healed.length !== filters.value[key].length) patch[key] = healed
  }
  if (Object.keys(patch).length) filters.value = { ...filters.value, ...patch }
}, { immediate: true })

const rateTable = computed(() => rateRes.value?.data ?? null)

const statsPending = computed(() => statsStatus.value === 'idle' || statsStatus.value === 'pending')

const contracts = computed<ContractLike[]>(() => listRes.value?.data?.contracts ?? [])
const pagination = computed(() => listRes.value?.data?.pagination ?? null)
const stats = computed(() => statsRes.value?.data ?? null)
/** La API no encontró la frase corrida y buscó sus palabras por separado. */
const searchEveryWord = computed(() => Boolean(listRes.value?.data?.meta?.searchEveryWord))
/** La búsqueda nombra a un organismo y la lista son sus compras. */
const searchOrganism = computed<{ name: string, ids: string[] } | null>(() => listRes.value?.data?.meta?.searchOrganism ?? null)
/** La misma vista con la frase entre comillas: busca el texto en todas las compras. */
const textSearch = computed(() => ({ query: { ...urlQueryNow(), search: `"${filters.value.search}"`, page: undefined } }))
const searchTimedOut = computed(() => Boolean(listRes.value?.data?.meta?.searchTimedOut))

/** Cuántas compras hay: el total de las estadísticas y, si no lo pudieron contar, el de la lista. */
const count = computed<number | null>(() => stats.value?.count ?? pagination.value?.total ?? null)
const countLabel = computed(() => {
  if (count.value === null) return null
  const capped = typeof stats.value?.count !== 'number' && pagination.value?.totalIsCapped
  return capped ? `+${formatNumber(count.value - 1)}` : formatNumber(count.value)
})

// --- Per-item características (focus mode) ---------------------------------
// In single-product mode the table shows the matched line's scraped detail
// (Marca, Presentación, Nombre comercial). Those live only in the scraped
// cache, keyed by compraId, so we batch-fetch them for the visible page:
// cached rows come back instantly, misses fill over repeat views.
type FeatureRec = { items: Array<{ nro: number, features: Array<{ name: string, value: string }>, variation?: string }>, object: string | null }
const featuresByCompra = ref<Map<string, FeatureRec>>(new Map())

const stripAccents = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()

/**
 * Value of the first feature matching `names`, tried IN ORDER — so
 * `['nombre comercial','presentacion']` prefers the commercial name and only
 * falls back to presentación. Accent/case-insensitive.
 */
function featureValue(compraId: string | null | undefined, nro: number | null | undefined, names: string[]): string | null {
  if (!compraId || nro == null) return null
  const rec = featuresByCompra.value.get(compraId)
  const item = rec?.items.find(i => i.nro === nro)
  if (!item) return null
  for (const w of names.map(stripAccents)) {
    const hit = item.features.find(f => stripAccents(f.name).includes(w))
    if (hit) return hit.value
  }
  return null
}

async function loadFeatures() {
  if (!focusCode.value) return
  const rows = (contracts.value as any[])
    .filter(c => c.compraId && c.ocid && !featuresByCompra.value.has(c.compraId))
    .map(c => ({ compraId: c.compraId as string, ocid: c.ocid as string }))
  if (!rows.length) return
  try {
    const res = await $fetch<any>('/api/contracts/item-features/batch', { method: 'POST', body: { items: rows.slice(0, 25) } })
    const next = new Map(featuresByCompra.value)
    for (const [id, v] of Object.entries<any>(res?.data ?? {})) if (v && !('pending' in v)) next.set(id, v)
    featuresByCompra.value = next
  }
  catch { /* leave cells blank; a later view retries */ }
}

watch(contracts, () => {
  loadFeatures()
}, { immediate: true })

/**
 * The histogram plots money when we could total it, and contract counts
 * when we couldn't.
 *
 * A broad filter set (the default `tag=award` matches 1.4M releases)
 * can't be summed inside the time budget, so `byYear[].value` comes back
 * null — which plotted a chart of nulls: an empty frame with a "$ 0"
 * axis. The counts are always exact, so show those and say so, rather
 * than render an empty box.
 */
const byYearIsCount = computed(() =>
  (stats.value?.byYear ?? []).some((d: any) => d.value === null || d.value === undefined),
)

/** True when the API actually totalled this filter set. */
const canTotal = computed(() =>
  typeof stats.value?.totalValue === 'number' && stats.value.totalValue > 0,
)

/**
 * Por qué falta el total, o null si no hay nada cierto que decir.
 * `totalValue: null` es «no se sumó». Un total de 0 es «se sumó y ningún registro informa monto».
 */
const noTotalReason = computed(() => {
  const total = stats.value?.totalValue
  if (statsPending.value || total === undefined || count.value === 0) return null
  if (byTenderData.value) return t('contracts.noticesHaveNoAmount')
  if (filters.value.tag.join() === 'awardUpdate') return t('contracts.amendmentsNotAdded')
  if (total === 0 && (excluded.value || income.value)) return null
  if (total === 0) return t(stats.value.amendments?.count ? 'contracts.amendmentsNotAdded' : 'contracts.noAmountOnRecord')
  return t(narrowed.value ? 'contracts.tooManyToTotal' : 'contracts.needFilter')
})

/** Registros con monto imposible que el total no suma. La ficha de cada uno explica el error. */
const excluded = computed(() => {
  const e = stats.value?.excluded
  return !statsPending.value && e?.count > 0 ? e : null
})

/** Lo que ganaron los proveedores del filtro, si en esas compras ganaron también otros. */
const ownShare = computed<number | null>(() => {
  const own = stats.value?.supplierShare?.totalValue
  return typeof own === 'number' && own < (stats.value?.totalValue ?? 0) * 0.995 ? own : null
})

/** Ajustes con monto que están en la lista y no en el total. Sin total, lo explica `noTotalReason`. */
const amendments = computed(() => {
  const a = stats.value?.amendments
  return !statsPending.value && stats.value?.totalValue > 0 && a?.count > 0 ? a : null
})

/** Registros con monto negativo: el organismo cobra, no gasta. El total no los resta. */
const income = computed(() => {
  const i = stats.value?.income
  return !statsPending.value && i?.count > 0 ? i : null
})

const byYear = computed(() =>
  (stats.value?.byYear ?? [])
    .filter((d: any) => d.year && (byYearIsCount.value ? d.count > 0 : d.value > 0))
    .map((d: any) => ({
      year: d.year,
      value: byYearIsCount.value ? d.count : d.value,
      count: d.count,
    }))
    .sort((a: any, b: any) => a.year - b.year),
)

/** El tope de paginado de la API: 2.500 filas de a 25. Pasado el tope responde 400. */
const MAX_PAGES = 100
const totalPages = computed(() => {
  const p = pagination.value
  if (!p) return error.value?.statusCode === 400 ? MAX_PAGES : 1
  // Sin conteo (una búsqueda muy común), la API dice al menos si hay una página más.
  if (typeof p.total !== 'number') return Math.max(1, p.estimatedTotalPages ?? 1)
  // The API caps deep pagination; don't advertise pages we refuse to serve.
  return Math.min(MAX_PAGES, Math.max(1, Math.ceil(p.total / (p.limit ?? 25))))
})

/** Hasta qué fila se puede llegar paginando, si hay más resultados que ésos. */
const reachable = computed(() => {
  const p = pagination.value
  const rows = MAX_PAGES * (p?.limit ?? 25)
  return typeof p?.total === 'number' && p.total > rows ? rows : null
})

/** Si hay un filtro por un dato que sólo traen los llamados. */
const byTenderData = computed(() => Boolean(filters.value.procurementMethodDetails.length || filters.value.status.length))

/**
 * Si el filtro junta datos de etapas distintas. El procedimiento y el estado viven en el llamado. El
 * proveedor y el monto viven en la adjudicación. Ninguna publicación trae los dos.
 */
const mixesStages = computed(() => {
  const f = filters.value
  if (!byTenderData.value) return false
  return excludesTenderStages(f.tag) || Boolean(f.suppliers.length || f.currency.length || f.hasAmount
    || f.amountFrom !== null || f.amountTo !== null)
})

function clearAll() {
  track('filter_clear', { surface: 'explorer' })
  filters.value = {
    // Back to the default view, not to an empty one: clearing should
    // land the reader on contracts again, not on a wall of $0 paperwork.
    search: '', tag: [...DEFAULT_TAGS], buyers: [], buyerIds: [], suppliers: [], category: [], categoryId: [],
    procurementMethodDetails: [],
    status: [], currency: [], yearFrom: null, yearTo: null,
    amountFrom: null, amountTo: null, hasAmount: false, hasReiteracion: false, ocids: [],
  }
  page.value = 1
}

const railOpen = ref(false)

/** Names every row: the explicit subject, else the stage-named fallback. */
const rowTitle = useContractTitle()

function itemCount(c: ContractLike): number {
  return (c.awards ?? []).reduce((n, a) => n + (a.items?.length ?? 0), 0)
}

// The buyer/supplier cells are the two other entities a reader wants to pivot
// on from a result row ("what else did this organismo buy?"), so each links to
// its profile.
function buyerLink(c: ContractLike): string | null {
  const id = c.buyer?.id
  return id ? localePath(`/buyers/${encodeURIComponent(id)}`) : null
}

function supplierLink(id?: string): string | null {
  return id ? localePath(supplierPath(id)) : null
}

/** How many item lines a row previews before collapsing to a count. */
const PREVIEW_ITEMS = 3

/**
 * "6 unidades", not "6unidad".
 *
 * The unit comes from the source in singular upper case ("UNIDAD",
 * "MENSUAL"). Lower-casing it is not enough — it has to agree with the
 * quantity, and only some of these units are nouns that pluralise. The
 * ones that are adjectival periods ("MENSUAL", "ANUAL") do not take an
 * -s here, so only pluralise the plain nouns.
 */
const PLURALISABLE = new Set(['unidad', 'kilo', 'kilogramo', 'litro', 'metro', 'hora', 'día', 'dia', 'mes', 'año', 'ano', 'caja', 'bolsa', 'paquete', 'juego', 'rollo', 'tonelada', 'gramo'])

function qtyLabel(it: { quantity?: number | null, unitName?: string }): string {
  const n = it.quantity ?? 0
  const qty = formatNumber(n)
  const raw = (it.unitName ?? '').trim().toLowerCase()
  if (!raw) return qty

  const plural = n !== 1 && PLURALISABLE.has(raw)
    ? (/[aeiou]$/.test(raw) ? `${raw}s` : `${raw}es`)
    : raw

  return `${qty} ${plural}`
}

/**
 * The lines actually bought, previewed under each row.
 *
 * A title alone reduces a three-line contract to one phrase, which is
 * how the item detail went missing from the table. Showing the real
 * lines — with quantity, unit and unit price — is the difference between
 * a list of names and a record you can read.
 */
function itemPreview(c: ContractLike) {
  const rows = orderLinesByMatch(contractItems(c), filters.value.search)
  return {
    rows: rows.slice(0, PREVIEW_ITEMS),
    more: Math.max(0, rows.length - PREVIEW_ITEMS),
  }
}

// ---- Full item list, in place ---------------------------------------
const itemsDialog = ref(false)
const itemsFor = ref<ContractLike | null>(null)

// Opens the preview popup for a row (from the object link or the "+N items"
// button). The dialog component owns the item table, its in-dialog filter, the
// total and the amount conversions — it just needs the contract and the rate
// table.
function openItems(c: ContractLike, source = 'explorer') {
  itemsFor.value = c
  itemsDialog.value = true
  track('items_preview_open', { source })
}

/**
 * Un clic en la celda del objeto abre la misma vista previa que el título.
 *
 * Clarity, 16 al 18-12-2026: `/contracts` juntó 18 clics muertos, más que cualquier otra
 * página. Los lectores clicaban la etapa («Adjudicación») y las líneas de ítems de la fila.
 *
 * Un enlace o un botón de la celda conserva su propia acción. Un clic con tecla modificadora
 * tampoco abre nada. Un clic que termina una selección de texto no abre nada: el lector copia.
 */
function onObjectCellClick(event: MouseEvent, c: ContractLike) {
  if ((event.target as Element | null)?.closest('a, button')) return
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  if (window.getSelection()?.toString()) return
  openItems(c, 'explorer_cell')
}

const siteUrl = useRuntimeConfig().public.siteUrl as string
const orgLd = useOrgLd()

useSeo(() => ({
  title: t('seo.contracts.title'),
  description: t('seo.contracts.description'),
  path: '/contracts',
  pages: pagination.value || error.value?.statusCode === 400 ? totalPages.value : null,
  // A filtered permutation is not its own page — every combination
  // canonicalises to the bare explorer so we don't ask a crawler to
  // index an infinite query space.
  noindex: activeCount.value > 0,
  kicker: 'Contratos',
  jsonLd: [
    {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      'name': t('seo.contracts.title'),
      'description': t('seo.contracts.description'),
    },
    {
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      // Mirrors what's actually on screen right now (current page/filters/sort),
      // capped well below the 25-row page size to keep the node small.
      'itemListElement': contracts.value.slice(0, 20).map((c, i) => ({
        '@type': 'ListItem',
        'position': i + 1,
        'name': rowTitle(c),
        'url': `${siteUrl}/contracts/${c.id}`,
      })),
    },
    orgLd,
  ],
}))
</script>

<template>
  <div class="u-container page">
    <header class="page__head">
      <div>
        <p class="u-eyebrow">
          {{ t('home.eyebrow') }}
        </p>
        <h1>{{ t('contracts.title') }}</h1>
      </div>
      <button
        class="railtoggle"
        type="button"
        data-tour="explorer-filters"
        @click="railOpen = true"
      >
        <v-icon size="18">
          mdi-tune-variant
        </v-icon>
        {{ t('contracts.searchAndFilter') }}
        <span
          v-if="activeCount"
          class="railtoggle__n"
        >{{ activeCount }}</span>
      </button>
    </header>

    <div class="explorer">
      <!-- Filter rail: a sidebar on desktop, a sheet on small screens. -->
      <aside
        class="explorer__rail"
        data-tour="explorer-filters"
        :aria-label="t('filters.title')"
      >
        <FilterRail
          v-model="filters"
          :options="options"
          :loading="optionsPending"
          @clear="clearAll"
        />
      </aside>

      <SiteDialog
        v-model="railOpen"
        :label="t('filters.title')"
        fullscreen
        transition="dialog-bottom-transition"
      >
        <div class="railsheet">
          <div class="railsheet__head">
            <h2>{{ t('filters.title') }}</h2>
            <button
              class="railsheet__x"
              type="button"
              :aria-label="t('nav.close')"
              @click="railOpen = false"
            >
              <v-icon>mdi-close</v-icon>
            </button>
          </div>
          <div class="railsheet__body">
            <FilterRail
              v-model="filters"
              :options="options"
              :loading="optionsPending"
              @clear="clearAll"
            />
          </div>
          <div class="railsheet__foot">
            <button
              class="railsheet__apply"
              type="button"
              @click="railOpen = false"
            >
              {{ countLabel ? t('contracts.resultsSummary', { count: countLabel }, count ?? 0) : t('common.apply') }}
            </button>
          </div>
        </div>
      </SiteDialog>

      <div class="explorer__main">
        <!-- ===== Insight strip =====
             What this filter set actually contains, before you read a
             single row: how many, worth how much, spread across which
             years. -->
        <div
          class="strip"
          data-tour="explorer-kpis"
        >
          <div class="strip__figures">
            <div class="strip__fig">
              <span class="strip__n">{{ statsPending ? '·····' : (countLabel ?? '—') }}</span>
              <span class="strip__l">{{ t('common.contracts') }}</span>
            </div>

            <!-- Totals only exist for a filter set narrow enough to sum.
                 A stack of "Sin monto" reads as broken; say what to do
                 instead. -->
            <template v-if="!statsPending && canTotal">
              <div class="strip__fig">
                <MoneyAmount
                  :amount="stats?.totalValue"
                  compact
                  size="lg"
                  align="start"
                />
                <span class="strip__l">{{ t('home.statSpending') }}</span>
              </div>
              <div class="strip__fig strip__fig--avg">
                <MoneyAmount
                  :amount="stats?.medianValue ?? stats?.avgValue"
                  compact
                  size="sm"
                  align="start"
                />
                <span class="strip__l">{{ stats?.medianValue ? t('home.statTypical') : t('suppliers.detail.avgContract') }}</span>
              </div>
            </template>

            <p
              v-else-if="noTotalReason"
              class="strip__hint"
            >
              {{ noTotalReason }}
            </p>
          </div>

          <div
            v-if="byYear.length > 1"
            class="strip__hist"
          >
            <p class="u-eyebrow strip__histl">
              {{ byYearIsCount ? t('contracts.histogramCount') : t('contracts.histogramValue') }}
            </p>
            <YearBars
              :data="byYear"
              :height="64"
              :unit="byYearIsCount ? 'count' : 'money'"
            />
          </div>

          <p
            v-if="canTotal && ownShare !== null"
            class="strip__hint strip__hint--wide"
          >
            {{ t('contracts.sharedAwards', { amount: formatMoney(ownShare, 'UYU', { compact: true }) }) }}
          </p>
          <p
            v-if="excluded"
            class="strip__hint strip__hint--wide"
          >
            {{ t('contracts.excluded', { n: formatNumber(excluded.count), amount: formatMoney(excluded.value, 'UYU', { compact: true }) }, excluded.count) }}
          </p>
          <p
            v-if="income"
            class="strip__hint strip__hint--wide"
          >
            {{ t('contracts.income', { n: formatNumber(income.count), amount: formatMoney(income.value, 'UYU', { compact: true }) }, income.count) }}
          </p>
          <p
            v-if="amendments"
            class="strip__hint strip__hint--wide"
          >
            {{ t('contracts.amendments', { n: formatNumber(amendments.count), amount: formatMoney(amendments.value, 'UYU', { compact: true }) }, amendments.count) }}
          </p>
        </div>

        <!-- ===== Toolbar ===== -->
        <div class="toolbar">
          <p class="toolbar__count">
            <span
              v-if="reachable"
              class="u-muted"
            >
              {{ t('contracts.tooMany', { shown: formatNumber(reachable) }) }}
            </span>
          </p>
          <label class="toolbar__sort">
            <span class="u-visually-hidden">{{ t('common.sortBy') }}</span>
            <select
              v-model="sort"
              class="toolbar__select"
            >
              <option
                v-if="filters.search"
                value="relevance"
              >
                {{ t('contracts.sort.relevance') }}
              </option>
              <option value="dateDesc">
                {{ t('contracts.sort.dateDesc') }}
              </option>
              <option value="dateAsc">
                {{ t('contracts.sort.dateAsc') }}
              </option>
              <option value="amountDesc">
                {{ t('contracts.sort.amountDesc') }}
              </option>
              <option value="amountAsc">
                {{ t('contracts.sort.amountAsc') }}
              </option>
              <template v-if="focusCode">
                <option value="itemPriceDesc">
                  {{ t('contracts.sort.itemPriceDesc') }}
                </option>
                <option value="itemPriceAsc">
                  {{ t('contracts.sort.itemPriceAsc') }}
                </option>
                <option value="itemQtyDesc">
                  {{ t('contracts.sort.itemQtyDesc') }}
                </option>
                <option value="itemQtyAsc">
                  {{ t('contracts.sort.itemQtyAsc') }}
                </option>
              </template>
            </select>
          </label>
        </div>

        <p
          v-if="searchEveryWord && contracts.length"
          class="search-note u-muted"
          role="status"
        >
          {{ t('contracts.everyWord', { search: filters.search }) }}
        </p>

        <p
          v-if="searchOrganism"
          class="search-note u-muted"
          role="status"
        >
          {{ t('contracts.organism', { name: searchOrganism.name, n: searchOrganism.ids.length }, searchOrganism.ids.length) }}
          <NuxtLink
            v-if="searchOrganism.ids.length === 1"
            :to="localePath(`/buyers/${searchOrganism.ids[0]}`)"
          >{{ t('contracts.organismPage') }}</NuxtLink>
          {{ ' ' }}
          <NuxtLink
            :to="textSearch"
            rel="nofollow"
          >{{ t('contracts.organismText', { search: filters.search }) }}</NuxtLink>
        </p>

        <!-- ===== Results ===== -->
        <PaginatedList
          v-model:page="page"
          :total-pages="totalPages"
          :nofollow="activeCount > 0"
        >
          <LoadError v-if="error" />

          <SkeletonList
            v-else-if="pending && !contracts.length"
            :rows="8"
          />

          <StatePanel
            v-else-if="searchTimedOut"
            :title="t('contracts.tooBroad.title')"
            :body="t('contracts.tooBroad.body', { search: filters.search })"
          />

          <StatePanel
            v-else-if="!contracts.length"
            :title="activeCount ? t('contracts.empty.title') : t('contracts.emptyInitial.title')"
            :body="mixesStages ? t('contracts.empty.mixesStages') : activeCount ? t('contracts.empty.body') : t('contracts.emptyInitial.body')"
            :action-label="activeCount ? t('contracts.empty.action') : undefined"
            @action="clearAll"
          />

          <div v-else>
            <table
              class="ctable dtable"
              data-tour="explorer-table"
            >
              <thead>
                <tr>
                  <th scope="col">
                    {{ t('contracts.table.object') }}
                  </th>
                  <template v-if="focusCode">
                    <th
                      scope="col"
                      class="ctable__c-prod"
                    >
                      {{ t('contracts.table.product') }}
                    </th>
                    <th
                      scope="col"
                      class="ctable__c-qty"
                    >
                      {{ t('contracts.table.qty') }}
                    </th>
                    <th
                      scope="col"
                      class="ctable__c-uprice"
                    >
                      {{ t('contracts.table.unitPrice') }}
                    </th>
                  </template>
                  <th
                    scope="col"
                    class="ctable__c-buyer"
                  >
                    {{ t('contracts.table.buyer') }}
                  </th>
                  <th
                    scope="col"
                    class="ctable__c-sup"
                  >
                    {{ t('contracts.table.supplier') }}
                  </th>
                  <th
                    scope="col"
                    class="ctable__c-date"
                  >
                    {{ t('contracts.table.date') }}
                  </th>
                  <th
                    scope="col"
                    class="ctable__c-amt"
                  >
                    {{ t('contracts.table.amount') }}
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="c in contracts"
                  :key="c.id"
                  class="ctable__row"
                >
                  <td
                    class="ctable__obj"
                    data-primary
                    @click="onObjectCellClick($event, c)"
                  >
                    <!-- A plain anchor, not <NuxtLink>: a RouterLink navigates
                         from its OWN click handler (router.push), so @click.prevent
                         can't reliably stop it. On a bare <a> the default action IS
                         the navigation, so .exact.prevent opens the preview on a
                         plain click while ⌘/Ctrl/middle-click still follow the href
                         to a new tab, and crawlers still see a real link. -->
                    <a
                      :href="localePath(`/contracts/${c.id}`)"
                      class="ctable__link"
                      @click.exact.prevent="openItems(c)"
                    >
                      {{ rowTitle(c) }}
                    </a>
                    <span class="ctable__sub">
                      <!-- The stage is why a row may carry no supplier or
                         amount. Naming it turns "missing data" into a
                         fact the reader can act on. -->
                      <span
                        v-if="primaryTag(c)"
                        class="tag"
                        :class="tagTone(primaryTag(c))"
                        :title="t(`contract.stageHelp.${primaryTag(c)}`)"
                      >{{ t(`contract.stage.${primaryTag(c)}`) }}</span>
                      <span
                        v-if="c.tender?.procurementMethodDetails"
                        class="ctable__method"
                      >{{ c.tender.procurementMethodDetails }}</span>
                      <span
                        v-if="itemCount(c) > 1"
                        class="ctable__method"
                      >{{ t('contract.itemsCount', itemCount(c), { n: itemCount(c) }) }}</span>
                    </span>

                    <!-- What was actually bought. The title collapses a
                       multi-line contract into one phrase; these are the
                       lines behind it. -->
                    <ul
                      v-if="itemPreview(c).rows.length"
                      class="items"
                    >
                      <li
                        v-for="(it, i) in itemPreview(c).rows"
                        :key="i"
                        class="items__row"
                      >
                        <span class="items__desc">{{ it.description || '—' }}</span>
                        <span
                          v-if="it.quantity"
                          class="items__qty"
                        >{{ qtyLabel(it) }}</span>
                        <MoneyAmount
                          v-if="it.unitAmount !== null"
                          :amount="it.unitAmount"
                          :currency="it.currency"
                          :rule="false"
                          size="sm"
                          compact
                        />
                      </li>
                      <!-- Opens the full item list in place. Sending the
                         reader to the detail page to answer "what else is
                         in this contract?" loses their filters and their
                         scroll position for one question. -->
                      <li
                        v-if="itemPreview(c).more"
                        class="items__more"
                      >
                        <button
                          type="button"
                          @click="openItems(c)"
                        >
                          {{ t('contracts.moreItems', itemPreview(c).more, { n: itemPreview(c).more }) }}
                        </button>
                      </li>
                    </ul>
                  </td>
                  <template v-if="focusCode">
                    <td
                      class="ctable__c-prod"
                      :data-label="t('contracts.table.product')"
                    >
                      <div>
                        <span class="u-clamp-2">{{ c.focusItem?.description || '—' }}</span>
                        <span
                          v-if="featureValue(c.compraId, c.focusItem?.nro, ['marca'])"
                          class="ctable__feat"
                        >{{ t('contracts.table.brand') }}: {{ featureValue(c.compraId, c.focusItem?.nro, ['marca']) }}</span>
                        <span
                          v-if="featureValue(c.compraId, c.focusItem?.nro, ['nombre comercial', 'modelo', 'presentacion'])"
                          class="ctable__feat"
                        >{{ featureValue(c.compraId, c.focusItem?.nro, ['nombre comercial', 'modelo', 'presentacion']) }}</span>
                      </div>
                    </td>
                    <td
                      class="ctable__c-qty u-mono"
                      :data-label="t('contracts.table.qty')"
                    >
                      <span>
                        {{ c.focusItem?.quantity != null ? formatNumber(c.focusItem.quantity) : '—' }}
                        <span
                          v-if="c.focusItem?.unitName"
                          class="ctable__unit"
                        >{{ c.focusItem.unitName }}</span>
                      </span>
                    </td>
                    <td
                      class="ctable__c-uprice"
                      :data-label="t('contracts.table.unitPrice')"
                    >
                      <MoneyAmount
                        :amount="c.focusItem?.unitAmount ?? null"
                        :currency="c.focusItem?.currency"
                        :rule="false"
                        size="sm"
                        compact
                      />
                    </td>
                  </template>
                  <td
                    class="ctable__c-buyer"
                    :data-label="t('contracts.table.buyer')"
                  >
                    <NuxtLink
                      v-if="buyerLink(c)"
                      :to="buyerLink(c) || ''"
                      class="ctable__elink u-clamp-2"
                    >{{ organismLabel(c.buyer?.id, c.buyer?.name) || c.buyer?.id }}</NuxtLink>
                    <span
                      v-else
                      class="u-clamp-2"
                    >{{ c.buyer?.name || '—' }}</span>
                  </td>
                  <td
                    class="ctable__c-sup"
                    :data-label="t('contracts.table.supplier')"
                  >
                    <NuxtLink
                      v-if="supplierLink(contractSuppliers(c)[0]?.id)"
                      :to="supplierLink(contractSuppliers(c)[0]?.id) || ''"
                      class="ctable__elink u-clamp-2"
                    >{{ contractSuppliers(c)[0]?.name }}</NuxtLink>
                    <span
                      v-else
                      class="u-clamp-2"
                    >{{ contractSuppliers(c)[0]?.name || '—' }}</span>
                  </td>
                  <td
                    class="ctable__c-date u-mono"
                    :data-label="t('contracts.table.date')"
                  >
                    {{ formatDate(contractDate(c)) }}
                  </td>
                  <td
                    class="ctable__c-amt"
                    :data-label="t('contracts.table.amount')"
                    :title="!isMoneyStage(c) ? t(noMoneyKey(c)) : undefined"
                  >
                    <MoneyAmount
                      :amount="contractAmount(c)"
                      :currency="contractCurrency(c)"
                      compact
                    />
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </PaginatedList>
      </div>
    </div>

    <!-- Click-to-preview: who / what / how much, without leaving the results. -->
    <ContractPreviewDialog
      v-model="itemsDialog"
      :contract="itemsFor"
      :rate-table="rateTable"
      :search-phrase="filters.search"
    />
  </div>
</template>

<style scoped>
.search-note {
  margin-bottom: var(--s-4);
}

.page { padding-block: var(--s-6) var(--s-8); }

.page__head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: var(--s-4);
  margin-bottom: var(--s-5);
}

.railtoggle {
  display: none;
  align-items: center;
  gap: var(--s-2);
  padding: var(--s-2) var(--s-4);
  border: 1px solid var(--rule-strong);
  border-radius: var(--r-md);
  background: var(--surface);
  color: var(--text);
  font-family: var(--font-body);
  font-weight: 600;
  font-size: var(--t-sm);
  cursor: pointer;
}

.railtoggle__n {
  display: grid;
  place-items: center;
  min-width: 18px;
  height: 18px;
  padding-inline: 4px;
  border-radius: var(--r-full);
  background: var(--celeste-deep);
  /* --celeste-deep flips light on the dark theme; --surface flips dark, so the
     digit stays readable on both (and is #fff on light, same as before). */
  color: var(--surface);
  font-family: var(--font-mono);
  font-size: 10px;
}

.explorer {
  display: grid;
  grid-template-columns: var(--rail) minmax(0, 1fr);
  gap: var(--s-6);
  align-items: start;
}

.explorer__rail {
  position: sticky;
  top: 78px;
  max-height: calc(100dvh - 96px - var(--notice-h, 0px));
  overflow-y: auto;
  padding-right: var(--s-2);
}

.explorer__main { min-width: 0; }

/* ---- Insight strip ---- */
.strip {
  display: grid;
  grid-template-columns: minmax(0, auto) minmax(0, 1fr);
  gap: var(--s-6);
  align-items: center;
  padding: var(--s-4) var(--s-5);
  background: var(--surface);
  border: 1px solid var(--rule);
  border-radius: var(--r-lg);
}

.strip__figures {
  display: flex;
  align-items: flex-start;
  gap: var(--s-6);
}

.strip__fig {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.strip__n {
  font-family: var(--font-display);
  font-size: var(--t-xl);
  font-weight: 700;
  font-stretch: 112%;
  line-height: 1.1;
  letter-spacing: -0.03em;
}

.strip__l {
  font-size: var(--t-xs);
  color: var(--text-muted);
}

.strip__hint {
  margin: 0;
  max-width: 34ch;
  font-size: var(--t-xs);
  line-height: 1.45;
  color: var(--text-muted);
  align-self: center;
}

.strip__hint--wide {
  grid-column: 1 / -1;
  max-width: none;
}

.strip__hist { min-width: 0; }

.strip__histl { margin: 0 0 var(--s-2); }

/* ---- Toolbar ---- */
.toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s-4);
  margin: var(--s-5) 0 var(--s-3);
}

.toolbar__count {
  margin: 0;
  font-size: var(--t-sm);
}

.toolbar__sort { margin-left: auto; }

.toolbar__select {
  padding: var(--s-2) var(--s-3);
  border: 1px solid var(--rule);
  border-radius: var(--r-md);
  background: var(--surface);
  color: var(--text);
  font-family: var(--font-body);
  font-size: var(--t-sm);
  cursor: pointer;
}

/* ---- Table ---- */
.ctable {
  width: 100%;
  min-width: 720px;
  border-collapse: collapse;
  background: var(--surface);
  border: 1px solid var(--rule);
  border-radius: var(--r-lg);
  overflow: hidden;
}

.ctable th {
  padding: var(--s-3) var(--s-4);
  text-align: left;
  font-family: var(--font-mono);
  font-size: var(--t-xs);
  font-weight: 500;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--text-muted);
  border-bottom: 1px solid var(--rule);
  white-space: nowrap;
}

.ctable td {
  padding: var(--s-3) var(--s-4);
  font-size: var(--t-sm);
  vertical-align: top;
  border-bottom: 1px solid var(--rule);
}

.ctable__row:last-child td { border-bottom: 0; }
.ctable__row:hover { background: var(--surface-sunken); }

.ctable__obj { max-width: 340px; }

/* La celda entera abre la vista previa (ver onObjectCellClick). */
.ctable__sub,
.items { cursor: pointer; }

.ctable__link {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  overflow-wrap: anywhere;
  font-weight: 600;
  color: var(--text);
  text-decoration: none;
}

.ctable__link:hover {
  color: var(--celeste-deep);
  text-decoration: underline;
}

.ctable__sub {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s-2);
  margin-top: var(--s-2);
}

.ctable__method {
  font-family: var(--font-mono);
  font-size: var(--t-xs);
  color: var(--text-muted);
}

/* ---- Item preview ----
   Indented under the title and set on a rule, so it reads as detail
   belonging to the row rather than as more rows. */
.items {
  margin: var(--s-2) 0 0;
  padding: 0 0 0 var(--s-3);
  list-style: none;
  border-left: 2px solid var(--rule);
}

.items__row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  align-items: baseline;
  gap: var(--s-2) var(--s-3);
  padding: 2px 0;
}

.items__desc {
  font-size: var(--t-xs);
  color: var(--text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.items__qty {
  font-family: var(--font-mono);
  font-size: var(--t-xs);
  color: var(--text-muted);
  white-space: nowrap;
}

.items__more {
  padding-top: 2px;
}

.items__more button {
  padding: 0;
  border: 0;
  background: none;
  font-family: var(--font-body);
  font-size: var(--t-xs);
  font-weight: 600;
  color: var(--celeste-deep);
  cursor: pointer;
}

.items__more button:hover { text-decoration: underline; }

.ctable__c-buyer,
.ctable__c-sup {
  max-width: 190px;
  color: var(--text-muted);
}

/* Secondary links: they must not out-shout the row title, so they stay muted
   and only reveal themselves (celeste + underline) on hover/focus. */
.ctable__elink {
  color: inherit;
  text-decoration: none;
  overflow-wrap: anywhere;
}

.ctable__elink:hover,
.ctable__elink:focus-visible {
  color: var(--celeste-deep);
  text-decoration: underline;
}

.ctable__c-date {
  white-space: nowrap;
  color: var(--text-muted);
  font-size: var(--t-xs);
}

.ctable td.ctable__c-amt,
.ctable th.ctable__c-amt { text-align: right; }

/* ---- Product-focus columns (single catalogue code filtered) ---- */
.ctable__c-prod { max-width: 260px; }
.ctable__feat {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  margin-top: 2px;
  font-size: var(--t-xs);
  color: var(--text-muted);
}
.ctable__c-qty { white-space: nowrap; color: var(--text-muted); font-size: var(--t-xs); }
.ctable__unit { margin-left: 0.4ch; color: var(--text-muted); }
.ctable td.ctable__c-uprice,
.ctable th.ctable__c-uprice { text-align: right; white-space: nowrap; }

/* ---- States ---- */

/* ---- Rail sheet (mobile) ---- */
.railsheet {
  display: flex;
  flex-direction: column;
  height: 100dvh;
  background: var(--bg);
}

.railsheet__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: var(--s-4) var(--s-5);
  border-bottom: 1px solid var(--rule);
  background: var(--surface);
}

/* A sheet header is a label, not a page title — the global h2 scale
   (up to 2rem) is sized for section headings on a full page. */
.railsheet__head h2 {
  font-size: var(--t-md);
  letter-spacing: -0.01em;
}

.railsheet__x {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border: 0;
  border-radius: var(--r-md);
  background: transparent;
  color: var(--text);
  cursor: pointer;
}

.railsheet__body {
  flex: 1 1 auto;
  overflow-y: auto;
  padding: var(--s-5);
}

.railsheet__foot {
  padding: var(--s-4) var(--s-5) calc(var(--s-4) + env(safe-area-inset-bottom));
  border-top: 1px solid var(--rule);
  background: var(--surface);
}

.railsheet__apply {
  width: 100%;
  padding: var(--s-3);
  border: 0;
  border-radius: var(--r-md);
  background: var(--ink);
  color: #fff;
  font-family: var(--font-body);
  font-weight: 600;
  cursor: pointer;
}

/* ---- Responsive ---- */
@media (max-width: 1080px) {
  .explorer { grid-template-columns: minmax(0, 1fr); }
  .explorer__rail { display: none; }
  .railtoggle { display: inline-flex; }
}

@media (max-width: 820px) {
  .strip { grid-template-columns: minmax(0, 1fr); gap: var(--s-4); }
}

@media (max-width: 560px) {
  .strip__figures { gap: var(--s-4); flex-wrap: wrap; }
  .strip__fig--avg { display: none; }
  /* La búsqueda vive en este panel. En un teléfono el botón va a todo el ancho y lo dice. */
  .page__head { flex-direction: column; align-items: stretch; }
  .railtoggle { justify-content: center; }
}

/* Letra al doble en el navegador, o un teléfono de menos de 352 px (DESIGN.md, «Large text»). */
@media (max-width: 22rem) {
  .toolbar { flex-wrap: wrap; }
  .toolbar__sort,
  .toolbar__select { max-width: 100%; }
}
</style>
