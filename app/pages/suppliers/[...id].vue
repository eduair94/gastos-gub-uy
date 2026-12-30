<script setup lang="ts">
import { organismFilter, organismLabel } from '#shared/organism-body'
import { supplierPath } from '#shared/utils/supplier-path'
import { toQueryListParam } from '#shared/utils/query-list'

/**
 * A supplier's profile.
 *
 * ## Where each number comes from, and why it matters
 *
 * There are two bases for supplier money in this dataset and they must never
 * be mixed in one figure:
 *
 *  1. `supplier_patterns` — a precomputed snapshot (`lastUpdated`) holding
 *     `totalValue` / `avgContractValue`. It is the ONLY source with a
 *     per-supplier total, so the headline and the stat row read from it.
 *
 *  2. `releases.amount.primaryAmount` — the live per-release figure that
 *     `contracts/stats` sums. Verified against the live DB: it is populated
 *     on 600 of 2.17M releases (all 2025), and on **zero** releases belonging
 *     to any supplier in `supplier_patterns` — the snapshot was built from an
 *     earlier ingest whose supplier ids carry a slash (`R/210002980010`),
 *     while the re-synced 2025 releases use `R213382910014`.
 *
 * So the by-year, by-buyer and concentration sections below are wired to (2)
 * — the only basis on which those breakdowns are computable — and each is
 * guarded on the values actually being there. Today they render nothing;
 * showing zeroed gold bars would be a lie about the data rather than a fact
 * about it. They light up on their own if the amount enrichment lands.
 *
 * A ratio (concentration) is only ever taken within a single basis.
 */
interface SupplierPattern {
  supplierId: string
  name: string
  totalContracts: number
  buyerCount: number
  totalValue: number
  avgContractValue: number
  directAwardCount: number
  tenderAwardCount: number
  onlyDirectAward: boolean
  yearCount: number
  years: number[]
  topCategories?: { category: string, totalAmount: number, contractCount: number }[]
  lastUpdated?: string
}

const { t } = useI18n()
const { counted, countedPeriod } = useCounted()
const localePath = useLocalePath()
const route = useRoute()
// Resolved in setup scope: the useSeo getter below runs inside a computed,
// where the Nuxt instance is no longer reachable.
const siteUrl = useRuntimeConfig().public.siteUrl as string

/**
 * Supplier ids carry a forward slash — `R/210002980010` is the real format in
 * both `supplier_patterns.supplierId` and `awards[].suppliers[].id`.
 *
 * That is why this route is a catch-all rather than `[id].vue`: Vue Router
 * decodes `%2F` back to `/` while resolving a path, so a single-segment route
 * could never match a link to one of these ids and every row in the directory
 * pointed at a 404. The catch-all takes the slash as a real separator and we
 * rejoin the segments here. Params arrive already decoded.
 */
const supplierId = computed(() => {
  const raw = route.params.id
  return (Array.isArray(raw) ? raw.join('/') : String(raw ?? '')).trim()
})

/** The API takes the id as ONE path segment, so the slash must be escaped. */
const encodedId = computed(() => encodeURIComponent(supplierId.value))

/** The page's own URL, where the slash stays a separator. One canonical per
 *  supplier: the encoded and unencoded forms must not both be indexable. */
const pagePath = computed(() => supplierPath(supplierId.value))

const { data: detailRes, error: detailError } = await useFetch<any>(
  () => `/api/suppliers/${encodedId.value}`,
)

const supplier = computed<SupplierPattern | null>(() => detailRes.value?.data?.supplier ?? null)

// Un RUT sin la grafía del corpus («213300470015», «21-330047-0015») responde con la
// ficha de ese RUT. La URL pasa a la de esa ficha, para que exista una sola.
const recordId = supplier.value?.supplierId.trim()
if (recordId && recordId !== supplierId.value) {
  await navigateTo(localePath(supplierPath(recordId)), { redirectCode: 301, replace: true })
}

/**
 * Las otras fichas del mismo RUT. El feed cambió la grafía del id durante 2025: antes
 * `R/…`, ahora `R…`. El 22-12-2026 hay 7.111 proveedores con las dos fichas. El total
 * de cada una cuenta sólo los contratos de su grafía, y la vieja termina en 2025.
 */
const otherRecordNotes = computed(() => groupOtherRecords(
  detailRes.value?.data?.otherRecords ?? [],
  supplier.value?.supplierId ?? supplierId.value,
).map((r) => {
  const first = r.years[0]
  const last = r.years[r.years.length - 1]
  return {
    id: r.supplierId,
    linkable: r.linkable,
    text: t('suppliers.detail.otherRecord', {
      contracts: formatNumber(r.totalContracts),
      contractWord: t('seo.units.contrato', r.totalContracts),
      amount: formatMoney(r.totalValue, 'UYU', { compact: true }),
      years: first === last ? String(first ?? '—') : `${first}–${last}`,
    }),
  }
}))
/** DEI industrial-registry record when this supplier's RUT is registered (else null). */
const dei = computed(() => detailRes.value?.data?.dei ?? null)
/** RUPE state-provider record (91.7% coverage), including the literal registration state. */
const rupe = computed(() => detailRes.value?.data?.rupe ?? null)
/** Sanitized contact enrichment (email/website/phone) + the METHOD provenance. */
const contact = computed(() => detailRes.value?.data?.contact ?? null)
const contactMethods = computed<string[]>(() => contact.value?.methods ?? [])
/** How each enrichment method is badged (label + css modifier). */
// Un 5xx no es un 404: un fallo transitorio corta con su propio código. Ver app/utils/fetch-error.ts.
throwIfTransientFetchError(detailError.value)
const notFound = computed(() => detailError.value?.statusCode === 404 || (!supplier.value && !!detailError.value))

// 344 proveedores tienen adjudicaciones y no tienen ficha (24-12-2026): compraron en un remate del
// Estado, con monto negativo, o su adjudicación no informa monto. El lector llega desde el contrato,
// así que va a la lista de sus contratos. Si esa consulta falla, queda la página de 404.
if (notFound.value) {
  const res = await $fetch<any>('/api/contracts', { query: { supplierIds: supplierId.value, limit: 1 } }).catch(() => null)
  const suppliers = (res?.data?.contracts?.[0]?.awards ?? []).flatMap((a: any) => a.suppliers ?? [])
  const name = suppliers.find((s: any) => s.id === supplierId.value)?.name
  if (name) await navigateTo(localePath(`/contracts?suppliers=${toQueryListParam(name)}`), { redirectCode: 302, replace: true })
}

// A 404 must answer 404, not a 200 carrying an apology — but the state itself
// stays on-brand and translated rather than falling through to error.vue.
if (import.meta.server && notFound.value) {
  setResponseStatus(useRequestEvent()!, 404)
}

// An id that matches no supplier has no contracts to look up either; don't
// spend three more queries proving it. `notFound` is settled by the await
// above and cannot change for this id, so reading it once here is safe.
const exists = !notFound.value

// ---- Their contracts ----------------------------------------------
// Read from /api/contracts rather than the `recentContracts` the supplier
// endpoint bundles: that one's projection drops `amount` and `buyer.id`, so
// every row would render "sin monto" even where a figure exists.
//
// Los pedidos de acá abajo no dependen uno del otro: salen juntos y se esperan una sola vez, en el
// `Promise.all`. En fila sumaban 1,3 s antes de mostrar la ficha (30-12-2026).
const listRequest = useFetch<any>('/api/contracts', {
  query: computed(() => ({
    supplierIds: supplierId.value,
    limit: 8,
    sortBy: 'date',
    sortOrder: 'desc',
  })),
  immediate: exists,
})

// The oldest contract, for the "first contract" stat. One indexed row.
const firstRequest = useFetch<any>('/api/contracts', {
  query: computed(() => ({
    supplierIds: supplierId.value,
    limit: 1,
    sortBy: 'date',
    sortOrder: 'asc',
  })),
  key: computed(() => `supplier-first-${supplierId.value}`),
  immediate: exists,
})

// Breakdowns. See the header note on why these are guarded.
/**
 * Consumer-protection sanctions against this firm, from the precomputed UDECO cross-reference.
 *
 * The join is the 12-digit RUT inside supplierId: the corpus stores it as "R/214803890012",
 * "R/214803890012 " (trailing space), "R211003420017" (no slash) and bare, so only a digit
 * normalisation reaches all four. Absent for most suppliers, and absence means nothing.
 */
const RUT_DIGITS = 12

const supplierRut = computed(() => {
  const digits = supplierId.value.replace(/\D/g, '')
  return digits.length === RUT_DIGITS ? digits : ''
})

const sancionesRequest = useFetch<any>('/api/analytics/sanciones', {
  query: computed(() => ({ rut: supplierRut.value, limit: 1 })),
  immediate: Boolean(supplierRut.value),
})

const statsRequest = useFetch<any>('/api/contracts/stats', {
  query: computed(() => ({ supplierIds: supplierId.value })),
  immediate: exists,
})

await Promise.all([listRequest, firstRequest, sancionesRequest, statsRequest])

const { data: listRes } = listRequest
const { data: firstRes } = firstRequest
const { data: sancionesRes } = sancionesRequest
const { data: statsRes } = statsRequest

/**
 * The firm's UDECO record, or null when it has none.
 *
 * The returned rut is checked against this supplier's. Without that check an empty `rut` param
 * would fall through to the unfiltered list and the panel would show a DIFFERENT company's
 * sanctions on this profile — the worst failure this page could have.
 */
const sanciones = computed<any | null>(() => {
  const firm = sancionesRes.value?.data?.firms?.[0]
  if (!firm || !supplierRut.value) return null
  return firm.rut === supplierRut.value ? firm : null
})

/** UTC-read, like every other date on the site: midnight must not roll back a day in Uruguay. */
function formatUdecoDate(value?: string | Date | null): string {
  if (!value) return '—'
  const d = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(d.getTime())) return '—'
  return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`
}

const contracts = computed<ContractLike[]>(() => listRes.value?.data?.contracts ?? [])
const contractTotal = computed<number | null>(() => listRes.value?.data?.pagination?.total ?? null)
const stats = computed(() => statsRes.value?.data ?? null)

const lastDate = computed(() => contractDate(contracts.value[0]))
const firstDate = computed(() => contractDate(firstRes.value?.data?.contracts?.[0]))

const activeYears = computed(() => [...(supplier.value?.years ?? [])].sort((a, b) => a - b))

// ---- Guarded breakdowns -------------------------------------------
/** Lo que ganó este proveedor. El resto de `stats` describe las compras enteras, con lo que ganaron otros. */
const share = computed(() => stats.value?.supplierShare ?? null)

const byYear = computed(() =>
  (share.value?.byYear ?? [])
    .filter((d: any) => d.year && (d.value ?? 0) > 0)
    .sort((a: any, b: any) => a.year - b.year),
)

const byBuyer = computed(() =>
  (share.value?.topBuyers ?? []).filter((b: any) => (b.value ?? 0) > 0),
)

/** Share of revenue taken by the single largest buyer, within one basis. */
const concentration = computed(() => {
  const total = share.value?.totalValue ?? 0
  const top = byBuyer.value[0]
  if (!top || !(total > 0)) return null
  return { name: top.name, pct: Math.round((top.value / total) * 100) }
})

const categories = computed(() => supplier.value?.topCategories ?? [])

/** Nothing the source publishes supports a breakdown for this supplier. */
const hasBreakdown = computed(() =>
  byYear.value.length > 0 || byBuyer.value.length > 0 || categories.value.length > 0,
)

// See the note on the product page: the noun is pluralised by its own key
// because two independent counts share this sentence. The raw number selects
// the branch; the formatted string is what the reader sees.
/**
 * Lo que busca quien escribe el nombre de una empresa: quién es y dónde está.
 *
 * GSC, 28 días al 15-12-2026: las consultas con el nombre de un proveedor rankean en posición 6 a 11
 * con un CTR cercano a 0. «replast» tuvo 1.217 impresiones y 1 clic. El título y la descripción
 * sólo hablaban de plata cobrada. El RUT y la localidad salen del RUPE, y la ficha ya los muestra.
 * Sin RUPE, el título y la descripción quedan como antes.
 */
const rupeIdentity = computed(() => {
  const r = rupe.value as { rut?: string | null, localidad?: string | null, departamento?: string | null } | null
  if (!r?.rut) return null
  const parts = [r.localidad, r.departamento].filter(Boolean) as string[]
  if (!parts.length) return null
  return { rut: r.rut, place: [...new Set(parts)].join(', ') }
})

const seoDescription = computed(() => t(rupeIdentity.value ? 'seo.supplierDetail.descriptionRegistered' : 'seo.supplierDetail.description', {
  rut: rupeIdentity.value?.rut ?? '',
  place: rupeIdentity.value?.place ?? '',
  name: supplier.value?.name ?? '',
  amount: formatMoney(supplier.value?.totalValue, 'UYU', { compact: true }),
  contracts: formatNumber(supplier.value?.totalContracts),
  contractWord: t('seo.units.contrato', supplier.value?.totalContracts ?? 0),
  buyers: formatNumber(supplier.value?.buyerCount),
  buyerWord: t('seo.units.organismo', supplier.value?.buyerCount ?? 0),
}))

// Resolved in setup scope: the useSeo getter below can be re-invoked outside
// the component's active setup context, where useBreadcrumbLd's Nuxt-instance
// dependency is no longer reachable.
const breadcrumbLd = useBreadcrumbLd([
  { name: 'Proveedores', path: '/suppliers' },
  { name: supplier.value?.name ?? '' },
])

useSeo(() => ({
  title: notFound.value
    ? t('suppliers.detail.notFound.title')
    : rupeIdentity.value
      ? t('seo.supplierDetail.titleRegistered', { name: supplier.value?.name ?? '', rut: rupeIdentity.value.rut })
      : t('seo.supplierDetail.title', { name: supplier.value?.name ?? '' }),
  description: notFound.value ? t('suppliers.detail.notFound.body') : seoDescription.value,
  path: pagePath.value,
  noindex: notFound.value,
  kicker: 'Proveedor',
  // Spanish source data in translated chrome: the name, the figures and the item
  // text are identical in /en, so the English twin is a near-duplicate answering
  // no English query. Indexed in es only. See useSeo's defaultLocaleOnly.
  defaultLocaleOnly: true,
  stat: notFound.value || !supplier.value
    ? undefined
    : formatMoney(supplier.value.totalValue, 'UYU', { compact: true }),
  jsonLd: notFound.value || !supplier.value
    ? undefined
    : [
        {
          '@context': 'https://schema.org',
          '@type': 'Organization',
          'name': supplier.value.name,
          'identifier': supplier.value.supplierId,
          ...(rupeIdentity.value ? { taxID: rupeIdentity.value.rut } : {}),
          'description': seoDescription.value,
          'url': `${siteUrl}${pagePath.value}`,
        },
        breadcrumbLd,
      ],
}))
</script>

<template>
  <div class="u-container page">
    <!-- ===== Not found ===== -->
    <StatePanel
      v-if="notFound"
      :title="t('suppliers.detail.notFound.title')"
      :body="t('suppliers.detail.notFound.body')"
      :action-to="localePath('/suppliers')"
      :action-label="t('suppliers.detail.notFound.action')"
      level="h1"
    />

    <template v-else-if="supplier">
      <!-- ===== Header ===== -->
      <header class="head">
        <div class="head__id">
          <p class="u-eyebrow">
            {{ t('suppliers.detail.eyebrow') }}
          </p>
          <h1>{{ supplier.name }}</h1>
          <p class="head__rut u-mono">
            {{ supplier.supplierId }}
          </p>
          <!-- La gente seleccionaba el nombre y el RUT a mano para pegarlos en otro lado. -->
          <div class="head__copy">
            <CopyButton
              v-if="supplierRut"
              :value="supplierRut"
              :label="t('suppliers.detail.copyRut')"
              field="supplier_rut"
              show-label
            />
            <CopyButton
              :value="supplier.name"
              :label="t('suppliers.detail.copyName')"
              field="supplier_name"
              show-label
            />
          </div>
          <div
            v-if="supplier.onlyDirectAward"
            class="head__signals"
          >
            <OnlyDirectAwardChip :count="supplier.directAwardCount" />
          </div>
          <SourceBadges
            v-if="contactMethods.length"
            class="head__src"
            :methods="contactMethods"
          />
        </div>
        <div class="head__money">
          <MoneyAmount
            :amount="supplier.totalValue"
            size="xl"
            align="start"
          />
          <p class="head__moneyl">
            {{ t('suppliers.detail.totalEarned') }}
          </p>
        </div>
      </header>

      <!-- ===== Stat row ===== -->
      <dl class="stats">
        <div class="stats__i">
          <dt class="stats__l">
            {{ t('suppliers.detail.contractCount', supplier.totalContracts ?? 0) }}
          </dt>
          <dd class="stats__v">
            {{ formatNumber(supplier.totalContracts) }}
          </dd>
        </div>
        <div class="stats__i">
          <dt class="stats__l">
            {{ t('suppliers.detail.buyerCount', supplier.buyerCount ?? 0) }}
          </dt>
          <dd class="stats__v">
            {{ formatNumber(supplier.buyerCount) }}
          </dd>
        </div>
        <div class="stats__i">
          <dt class="stats__l">
            {{ t('suppliers.detail.avgContract') }}
          </dt>
          <dd class="stats__v">
            <MoneyAmount
              :amount="supplier.avgContractValue"
              compact
              size="sm"
              align="start"
            />
          </dd>
        </div>
        <div class="stats__i">
          <dt class="stats__l">
            {{ t('suppliers.detail.activeYears') }}
          </dt>
          <dd class="stats__v">
            {{ formatNumber(supplier.yearCount) }}
          </dd>
        </div>
        <div class="stats__i">
          <dt class="stats__l">
            {{ t('suppliers.detail.firstContract') }}
          </dt>
          <dd class="stats__v stats__v--date u-mono">
            {{ firstDate ? formatDate(firstDate) : (activeYears[0] ?? '—') }}
          </dd>
        </div>
        <div class="stats__i">
          <dt class="stats__l">
            {{ t('suppliers.detail.lastContract') }}
          </dt>
          <dd class="stats__v stats__v--date u-mono">
            {{ lastDate ? formatDate(lastDate) : (activeYears[activeYears.length - 1] ?? '—') }}
          </dd>
        </div>
      </dl>

      <!-- El total de arriba cuenta un solo código del RUT. Sin este aviso la ficha
           vieja presenta un historial que termina en 2025 como si fuera completo. -->
      <p
        v-for="note in otherRecordNotes"
        :key="note.id"
        class="otherrec"
      >
        {{ note.text }}
        <NuxtLink
          v-if="note.linkable"
          :to="localePath(supplierPath(note.id))"
        >
          {{ t('suppliers.detail.otherRecordLink', { id: note.id }) }}
        </NuxtLink>
      </p>

      <!-- ===== The record in one paragraph =====
           Same reason as the agency page: 43k supplier profiles whose only unique
           content is a stat row and a table read as thin, and give an assistant
           nothing to quote. Both sentences are generated from this firm's own
           loaded figures. The second one needs `stats`, which the source omits
           for suppliers with no published breakdown — hence the guard. -->
      <p
        v-if="activeYears.length"
        class="lede"
      >
        {{ t('suppliers.detail.summary', {
          name: supplier.name,
          amount: formatMoney(supplier.totalValue, 'UYU', { compact: true }),
          awards: counted('awards', supplier.totalContracts),
          buyers: counted('buyers', supplier.buyerCount),
          period: countedPeriod(activeYears[0]!, activeYears[activeYears.length - 1]!),
        }) }}
        <template v-if="concentration">
          {{ t('suppliers.detail.summaryTop', {
            buyer: concentration.name,
            share: formatNumber(concentration.pct),
          }) }}
        </template>
      </p>

      <!-- ===== Who it competes against =====
           Se presentó a N llamados y ganó M, más los rivales con los que más coincide.
           Lo habilita el bloque de oferentes de la ficha del gobierno: el feed OCDS
           publica sólo al ganador, así que las ofertas perdidas no existían en el corpus. -->
      <SupplierCompetition :supplier-id="supplierId" />

      <!-- ===== Industrial registry (DEI) =====
           Shown only when the supplier's RUT is a registered industrial company.
           Official MIEM open data, cross-referenced — a fact of record. -->
      <DeiPanel
        v-if="dei"
        :dei="dei"
        :supplier-name="supplier.name"
      />

      <!-- ===== State-provider registry (RUPE) =====
           Fallback location card for the ~85% of suppliers in RUPE but not DEI.
           Official ARCE open data, cross-referenced by RUT — a fact of record. -->
      <RupePanel
        v-if="rupe"
        :rupe="rupe"
        :supplier-name="supplier.name"
        :supplier-id="supplier.supplierId"
      />

      <!-- ===== Revenue by year =====
           Guarded: the bars are gold, so they may only ever carry money. -->
      <!-- ===== Sanciones de Defensa del Consumidor =====
           Renders only when UDECO actually sanctioned this firm. A sanction concerns how the firm
           treated CONSUMERS; it says nothing about whether any of its public contracts were
           irregular, and the copy states that rather than leaving it implied. -->
      <section
        v-if="sanciones"
        class="block"
      >
        <div class="block__head">
          <h2>{{ t('sanciones.panelTitle') }}</h2>
          <NuxtLink
            :to="localePath('/analytics/sanciones')"
            class="block__all"
          >
            {{ t('sanciones.panelLink') }}
          </NuxtLink>
        </div>
        <p class="block__help block__help--wide">
          {{ t('sanciones.caveat') }}
        </p>
        <p class="udeco__line">
          {{ t('sanciones.panelBody', {
            sanctions: counted('sanctions', sanciones.sanctions),
            period: countedPeriod(
              new Date(sanciones.firstSanctionAt).getUTCFullYear(),
              new Date(sanciones.lastSanctionAt).getUTCFullYear(),
            ),
            ur: formatNumber(Math.round(sanciones.totalUr)),
          }) }}
        </p>
        <!-- The acts themselves, not just their motives: when, what kind, for what, how much.
             The summary line above says how many; a reader checking it needs these. -->
        <div
          v-if="sanciones.detail?.length"
          class="tablewrap"
          role="region"
          tabindex="0"
          :aria-label="t('sanciones.panelTitle')"
        >
          <table class="udeco__table">
            <thead>
              <tr>
                <th>{{ t('sanciones.col.fecha') }}</th>
                <th>{{ t('sanciones.col.tipo') }}</th>
                <th>{{ t('sanciones.col.motivo') }}</th>
                <th class="udeco__num">
                  {{ t('sanciones.col.monto') }}
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="(s, i) in sanciones.detail"
                :key="i"
              >
                <td class="u-mono">
                  {{ formatUdecoDate(s.fecha) }}
                </td>
                <td>
                  <span
                    class="udeco__tipo"
                    :class="{ 'udeco__tipo--multa': s.tipo === 'Multa' }"
                  >{{ s.tipo ?? '—' }}</span>
                </td>
                <td>{{ s.motivo ?? '—' }}</td>
                <td class="udeco__num u-mono">
                  {{ s.montoUr > 0 ? `${Math.round(s.montoUr)} UR` : '—' }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- Fallback when the individual acts did not load: the motives are still real. -->
        <ul
          v-else
          class="udeco"
        >
          <li
            v-for="m in sanciones.motivos.slice(0, 8)"
            :key="m"
            class="udeco__item"
          >
            {{ m }}
          </li>
        </ul>
      </section>

      <section
        v-if="byYear.length > 1"
        class="block"
      >
        <div class="block__head">
          <h2>{{ t('suppliers.detail.byYearTitle') }}</h2>
        </div>
        <div class="panel panel--pad">
          <YearBars
            :data="byYear"
            :height="150"
          />
        </div>
      </section>

      <div class="cols">
        <!-- ===== Who buys from them ===== -->
        <section
          v-if="byBuyer.length"
          class="block"
        >
          <div class="block__head">
            <h2>{{ t('suppliers.detail.byBuyerTitle') }}</h2>
          </div>
          <p class="block__help">
            {{ t('suppliers.detail.byBuyerHelp') }}
          </p>
          <ol class="rank">
            <li
              v-for="b in byBuyer"
              :key="b.name"
              class="rank__row"
            >
              <NuxtLink
                :to="localePath({ path: '/contracts', query: { suppliers: supplier.supplierId, tag: '', ...organismFilter(b.id, b.name) } })"
                rel="nofollow"
                class="rank__link"
              >
                <span class="rank__name u-truncate">{{ b.name }}</span>
                <span class="rank__meta">{{ counted('contracts', b.count) }}</span>
                <MoneyAmount
                  :amount="b.value"
                  compact
                  size="sm"
                />
              </NuxtLink>
            </li>
          </ol>
        </section>

        <!-- ===== Client concentration =====
             A real transparency signal: a supplier living off one agency is
             a different kind of business than one selling across the state. -->
        <section
          v-if="concentration"
          class="block"
        >
          <div class="block__head">
            <h2>{{ t('suppliers.detail.concentrationTitle') }}</h2>
          </div>
          <div class="panel conc">
            <p class="conc__pct">
              {{ concentration.pct }}<span class="conc__sign">%</span>
            </p>
            <p class="conc__who u-truncate">
              {{ concentration.name }}
            </p>
            <p class="conc__help">
              {{ t('suppliers.detail.concentrationHelp') }}
            </p>
          </div>
        </section>
      </div>

      <!-- ===== What they sell ===== -->
      <section
        v-if="categories.length"
        class="block"
      >
        <div class="block__head">
          <h2>{{ t('suppliers.detail.categoriesTitle') }}</h2>
        </div>
        <ol class="rank">
          <li
            v-for="c in categories"
            :key="c.category"
            class="rank__row"
          >
            <div class="rank__link">
              <span class="rank__name u-truncate">{{ c.category }}</span>
              <span class="rank__meta">{{ counted('contracts', c.contractCount) }}</span>
              <MoneyAmount
                :amount="c.totalAmount"
                compact
                size="sm"
              />
            </div>
          </li>
        </ol>
      </section>

      <!-- ===== Their contracts ===== -->
      <section class="block">
        <div class="block__head">
          <h2>{{ t('suppliers.detail.contractsTitle') }}</h2>
          <NuxtLink
            v-if="contracts.length"
            :to="localePath({ path: '/contracts', query: { suppliers: supplier.supplierId } })"
            rel="nofollow"
            class="block__all"
          >
            {{ t('common.viewAll') }}
          </NuxtLink>
        </div>

        <StatePanel
          v-if="!contracts.length"
          :body="t('contracts.empty.body')"
          variant="inline"
        />

        <div v-else>
          <table class="ctable dtable">
            <thead>
              <tr>
                <th scope="col">
                  {{ t('contracts.table.object') }}
                </th>
                <th
                  scope="col"
                  class="ctable__c-buyer"
                >
                  {{ t('contracts.table.buyer') }}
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
                >
                  <NuxtLink
                    :to="localePath(`/contracts/${c.id}`)"
                    class="ctable__link"
                  >
                    {{ contractTitle(c) || t('common.contract') }}
                  </NuxtLink>
                  <span
                    v-if="c.tender?.procurementMethodDetails"
                    class="ctable__method"
                  >
                    {{ c.tender.procurementMethodDetails }}
                  </span>
                </td>
                <td
                  class="ctable__c-buyer"
                  :data-label="t('contracts.table.buyer')"
                >
                  <NuxtLink
                    v-if="c.buyer?.id"
                    :to="localePath(`/buyers/${encodeURIComponent(c.buyer.id)}`)"
                    class="ctable__blink u-clamp-2"
                  >
                    {{ organismLabel(c.buyer.id, c.buyer.name) }}
                  </NuxtLink>
                  <span
                    v-else
                    class="u-clamp-2"
                  >{{ c.buyer?.name || '—' }}</span>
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

        <p
          v-if="contractTotal && contractTotal > contracts.length"
          class="block__more"
        >
          {{ counted('contracts', contractTotal) }}
        </p>
      </section>

      <!-- ===== Source + honesty about the gaps ===== -->
      <footer class="source">
        <p
          v-if="!hasBreakdown"
          class="source__gap"
        >
          {{ t('suppliers.detail.dataNote') }}
        </p>
        <p class="source__note">
          {{ t('home.sourceNote') }}
          <span v-if="supplier.lastUpdated"> · {{ t('footer.lastUpdate', { date: formatDate(supplier.lastUpdated) }) }}</span>
        </p>
      </footer>
    </template>
  </div>
</template>

<style scoped>
.page { padding-block: var(--s-6) var(--s-8); }

/* ---- Header ---- */
.head {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: var(--s-5);
  align-items: end;
  padding-bottom: var(--s-5);
  border-bottom: 1px solid var(--rule);
}

.head__id { min-width: 0; max-width: 100%; }
.head__src { margin-top: 8px; }

.head h1 { margin: var(--s-3) 0 0; }

.head__copy {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s-2);
  margin-top: var(--s-2);
}

.head__rut {
  margin: var(--s-2) 0 0;
  font-size: var(--t-xs);
  color: var(--text-muted);
}

.head__signals {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s-2);
  margin-top: var(--s-2);
}

.head__money {
  display: flex;
  flex-direction: column;
  gap: var(--s-1);
}

.head__moneyl {
  margin: 0;
  font-size: var(--t-sm);
  color: var(--text-muted);
}

/* The generated opening paragraph. Body-size primary text; the measure cap sits
   on the <p> itself, never on a wrapper (DESIGN.md). */
.lede {
  margin: var(--s-5) 0 0;
  max-width: 68ch;
  font-size: var(--t-md);
  line-height: 1.6;
  color: var(--text);
}

/* ---- Otra ficha del mismo RUT ---- */
.otherrec {
  margin: var(--s-4) 0 0;
  padding: var(--s-3) var(--s-4);
  background: var(--surface);
  border: 1px solid var(--rule);
  border-radius: var(--r-lg);
  font-size: var(--t-sm);
  line-height: 1.5;
  color: var(--text);
}
.otherrec a { color: var(--celeste-deep); }

/* ---- Stat row ---- */
.stats {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: var(--s-4);
  margin: var(--s-5) 0 0;
  padding: var(--s-4) var(--s-5);
  background: var(--surface);
  border: 1px solid var(--rule);
  border-radius: var(--r-lg);
}

.stats__i { min-width: 0; }

.stats__l {
  font-size: var(--t-xs);
  color: var(--text-muted);
  line-height: 1.3;
}

.stats__v {
  margin: var(--s-2) 0 0;
  font-family: var(--font-display);
  font-size: var(--t-lg);
  font-weight: 700;
  font-stretch: 112%;
  letter-spacing: -0.02em;
  line-height: 1.1;
}

.stats__v--date {
  font-family: var(--font-mono);
  font-size: var(--t-sm);
  font-weight: 500;
  letter-spacing: 0;
}

/* ---- Blocks ---- */
.block { margin-top: var(--s-7); }

.block__head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--s-4);
  margin-bottom: var(--s-3);
}

.block__all {
  font-size: var(--t-sm);
  font-weight: 600;
  color: var(--celeste-deep);
  text-decoration: none;
  white-space: nowrap;
}

.block__all:hover { text-decoration: underline; }

.block__help {
  margin: 0 0 var(--s-3);
  max-width: 62ch;
  font-size: var(--t-sm);
  color: var(--text-muted);
}

.block__more {
  margin: var(--s-3) 0 0;
  font-family: var(--font-mono);
  font-size: var(--t-xs);
  color: var(--text-muted);
}

.panel--pad { padding: var(--s-5); }

.cols {
  display: grid;
  grid-template-columns: minmax(0, 1.6fr) minmax(0, 1fr);
  gap: var(--s-6);
  align-items: start;
}

/* An only child in the pair should not sit in a half-width column. */
.cols > .block:only-child { grid-column: 1 / -1; }

/* ---- Rank lists ---- */
.rank {
  margin: 0;
  padding: 0;
  list-style: none;
  border: 1px solid var(--rule);
  border-radius: var(--r-lg);
  background: var(--surface);
  overflow: hidden;
}

.rank__row + .rank__row { border-top: 1px solid var(--rule); }

.rank__link {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  align-items: center;
  gap: var(--s-4);
  padding: var(--s-3) var(--s-4);
  text-decoration: none;
  color: inherit;
  transition: background var(--dur) var(--ease);
}

a.rank__link:hover { background: var(--surface-sunken); }
/* La lista recorta lo que sale de su borde: el anillo de foco va hacia adentro. */
a.rank__link:focus-visible { outline-offset: -2px; }

.rank__name {
  font-size: var(--t-sm);
  font-weight: 600;
}

.rank__meta {
  font-family: var(--font-mono);
  font-size: var(--t-xs);
  color: var(--text-muted);
  white-space: nowrap;
}

/* ---- Concentration ---- */
.conc { padding: var(--s-5); }

.conc__pct {
  margin: 0;
  font-family: var(--font-display);
  font-size: var(--t-2xl);
  font-weight: 800;
  font-stretch: 112%;
  line-height: 1;
  letter-spacing: -0.04em;
}

.conc__sign {
  margin-left: 2px;
  font-size: 0.5em;
  color: var(--text-muted);
}

.conc__who {
  margin: var(--s-2) 0 0;
  font-size: var(--t-sm);
  font-weight: 600;
}

.conc__help {
  margin: var(--s-3) 0 0;
  font-size: var(--t-xs);
  color: var(--text-muted);
  line-height: 1.5;
}

/* ---- Table ---- */
.ctable {
  width: 100%;
  min-width: 640px;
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

.ctable__link {
  font-weight: 600;
  color: var(--text);
  text-decoration: none;
}

.ctable__link:hover {
  color: var(--celeste-deep);
  text-decoration: underline;
}

.ctable__method {
  display: block;
  margin-top: 2px;
  font-family: var(--font-mono);
  font-size: var(--t-xs);
  color: var(--text-muted);
}

.ctable__c-buyer {
  max-width: 220px;
  color: var(--text-muted);
}

.ctable__blink {
  color: var(--text-muted);
  text-decoration: none;
}

.ctable__blink:hover {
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

/* ---- States ---- */
/* ---- Source ---- */
.source {
  margin-top: var(--s-7);
  padding-top: var(--s-5);
  border-top: 1px solid var(--rule);
}

.source__gap,
.source__note {
  margin: 0;
  max-width: 68ch;
  font-size: var(--t-sm);
  color: var(--text-muted);
}

.source__gap { margin-bottom: var(--s-2); }

/* ---- Responsive ---- */
@media (max-width: 1000px) {
  .cols { grid-template-columns: minmax(0, 1fr); }
  .stats { grid-template-columns: repeat(3, minmax(0, 1fr)); row-gap: var(--s-5); }
}

@media (max-width: 720px) {
  .head {
    grid-template-columns: minmax(0, 1fr);
    align-items: start;
    gap: var(--s-4);
  }
}

@media (max-width: 480px) {
  .stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }

  .rank__link {
    grid-template-columns: minmax(0, 1fr) auto;
    row-gap: var(--s-1);
  }

  .rank__meta { grid-column: 1; grid-row: 2; }
  .rank__link :deep(.money) { grid-column: 2; grid-row: 1 / span 2; }
}

/* ---- Sanciones de Defensa del Consumidor ---- */
.udeco__line { margin: 0 0 var(--s-3); font-size: var(--t-sm); }
.udeco { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: var(--s-2); }

.udeco__item {
  border: 1px solid var(--rule);
  border-radius: var(--r-sm);
  padding: 2px var(--s-2);
  font-size: var(--t-xs);
  color: var(--text-muted);
}

/* Wide content owns its own scroll container; the body never scrolls sideways (DESIGN.md). */
.tablewrap { overflow-x: auto; border: 1px solid var(--rule); border-radius: var(--r-md); }

.udeco__table { width: 100%; border-collapse: collapse; font-size: var(--t-xs); }
.udeco__table th, .udeco__table td { padding: var(--s-2) var(--s-3); text-align: left; vertical-align: top; }
.udeco__table thead th { background: var(--surface-sunken); text-transform: uppercase; letter-spacing: 0.04em; }
.udeco__table tbody tr + tr td { border-top: 1px solid var(--rule); }
.udeco__num { text-align: right; white-space: nowrap; }

/* A fine is marked by the WORD plus weight — never by colour alone. */
.udeco__tipo { color: var(--text-muted); }
.udeco__tipo--multa { color: var(--alerta); font-weight: 600; }

/* Letra al doble en el navegador, o un teléfono de menos de 352 px (DESIGN.md, «Large text»). */
@media (max-width: 22rem) {
  .block__head > h2 { min-width: 0; }
  .block__all { white-space: normal; }
}
</style>
