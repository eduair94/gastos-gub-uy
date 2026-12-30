<script setup lang="ts">
import { organismLabel } from '#shared/organism-body'
import { supplierPath } from '#shared/utils/supplier-path'
import { ANOMALY_RECENT_SORT_FIELD, formatAnomalySourceDate } from '~/utils/anomaly-list'

const { t } = useI18n()
const { counted } = useCounted()
const localePath = useLocalePath()
const router = useRouter()
const { track } = useAnalytics()
// Resolved in setup: the useSeo getter below runs lazily, and Nuxt
// composables throw if first called outside a setup context.
const siteUrl = useRuntimeConfig().public.siteUrl

const query = ref('')

function submit() {
  const q = query.value.trim()
  // An empty box is "take me to the explorer", not a search.
  if (q) track('search', { search_term: q, location: 'hero' })
  router.push(q
    ? { path: localePath('/contracts'), query: { search: q } }
    : { path: localePath('/contracts') })
}

// Server-rendered so the numbers and the ledger are in the HTML a
// crawler sees, not fetched after hydration.
const metricsRequest = useFetch<any>('/api/dashboard/metrics')
const latestRequest = useFetch<any>('/api/contracts', {
  query: { limit: 7, sortBy: 'date', sortOrder: 'desc', hasAmount: 'true' },
})
const trendsRequest = useFetch<any>('/api/dashboard/spending-trends', {
  query: { groupBy: 'year' },
})
const suppliersRequest = useFetch<any>('/api/analytics/top-suppliers', { query: { limit: 6 } })
const buyersRequest = useFetch<any>('/api/analytics/top-buyers', { query: { limit: 6 } })
// "Qué mirar de cerca" — the flags the AI review could NOT explain, newest purchase first.
//
// This panel used to ask for `severity=critical, sortBy=confidence`, and it froze. `confidence` is
// clamp(0.5 + 0.05*(|z| - 3.5)) * n/(n + 20): both factors SATURATE, so every flag on a big baseline
// with a large z scores ~0.99 and the ranking never moves. All four slots sat on TIMBRE PROFESIONAL
// (baseline n = 8036) for months, the newest of them from June.
//
// Sorting the same critical set by date is not the fix either: of 131 criticals with a source date
// in the last two months, 129 were triaged `explainable: yes` (error-carga / producto-distinto).
// That is data-entry noise, and it already has its own page at /analytics/errores-carga.
// `ai=unexplained` is the site's own definition of the real signal (see /analytics/unexplained), it
// holds ~69 flags and gains a few every week, so ordering it by source date keeps the panel both
// honest and live. Re-measure with tests/unit/home-anomalies.verify.ts.
const anomaliesRequest = useFetch<any>('/api/analytics/anomalies', {
  query: { limit: 4, ai: 'unexplained', sortBy: ANOMALY_RECENT_SORT_FIELD, sortOrder: 'desc' },
})
const statsRequest = useFetch<any>('/api/contracts/stats')

// Firms the State's own consumer agency sanctioned, that the State keeps buying from. Ordered by
// the penalty UDECO imposed rather than by contract size, so the teaser leads with the firms that
// were actually punished the most and not with the biggest supplier carrying one caution.
const sancionesRequest = useFetch<any>('/api/analytics/sanciones', {
  query: { limit: 3, sortBy: 'fines' },
})

const reviewsRequest = useFetch<any>('/api/site/reviews')

// Los nueve pedidos salen juntos y se esperan una sola vez: ninguno depende de otro.
await Promise.all([
  metricsRequest,
  latestRequest,
  trendsRequest,
  suppliersRequest,
  buyersRequest,
  anomaliesRequest,
  statsRequest,
  sancionesRequest,
  reviewsRequest,
])

const { data: metricsRes } = metricsRequest
const { data: latestRes } = latestRequest
const { data: trendsRes } = trendsRequest
const { data: suppliersRes } = suppliersRequest
const { data: buyersRes } = buyersRequest
const { data: anomaliesRes } = anomaliesRequest
const { data: statsRes } = statsRequest
const { data: sancionesRes } = sancionesRequest
const { data: reviewsRes } = reviewsRequest

const metrics = computed(() => metricsRes.value?.data ?? null)
const stats = computed(() => statsRes.value?.data ?? null)
const latest = computed<ContractLike[]>(() => latestRes.value?.data?.contracts ?? [])

// `estimatedDocumentCount` is live and accurate; the precomputed
// dashboard_metrics doc is a stale snapshot on a different basis.
const contractCount = computed(() => stats.value?.count ?? metrics.value?.totalContracts)
const topSuppliers = computed(() => suppliersRes.value?.data ?? [])
const topBuyers = computed(() => buyersRes.value?.data ?? [])
const anomalies = computed(() => anomaliesRes.value?.data?.anomalies ?? anomaliesRes.value?.data ?? [])

const sancionadas = computed<any[]>(() => sancionesRes.value?.data?.firms ?? [])
const sancionesMeta = computed<any>(() => sancionesRes.value?.data?.meta ?? null)

/** Purchase date of a flag, falling back to its year on the older rows that carry no source date. */
function flagDate(a: any): string {
  return formatAnomalySourceDate(a?.sourceDate) ?? String(a?.sourceYear ?? a?.metadata?.year ?? '')
}

// Years the data actually covers, from filter_data via stats.byYear.
const knownYears = computed<Set<number>>(() =>
  new Set((stats.value?.byYear ?? []).map((d: any) => d.year).filter(Boolean)),
)

const trends = computed(() => {
  const raw = trendsRes.value?.data ?? []
  return raw
    .map((d: any) => ({
      year: d.year ?? (d.date ? new Date(d.date).getUTCFullYear() : null),
      value: d.value ?? 0,
      count: d.count ?? 0,
    }))
    // spending_trends carries a 2001 bucket that no release falls in;
    // plotting it contradicts the "desde 2002" the lead states.
    .filter((d: any) => d.year && d.value > 0 && (!knownYears.value.size || knownYears.value.has(d.year)))
    .sort((a: any, b: any) => a.year - b.year)
})

// From filter_data (via stats.byYear), which is derived from sourceYear
// and starts at 2002. The precomputed spending_trends collection carries
// a 2001 bucket that no release actually falls in, and this number is a
// factual claim in the hero copy.
const firstYear = computed(() => {
  const years = (stats.value?.byYear ?? []).map((d: any) => d.year).filter(Boolean)
  return years.length ? Math.min(...years) : 2002
})

// The precomputed metrics doc is a snapshot, not live. Say when it was
// taken rather than implying the totals are current.
const dataAsOf = computed(() => metrics.value?.calculatedAt ?? null)

useSeo(() => ({
  title: t('seo.home.title'),
  description: t('seo.home.description', { count: formatNumber(contractCount.value) }),
  path: '/',
  jsonLd: {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    'name': t('brand.name'),
    'description': t('seo.home.description', { count: formatNumber(contractCount.value) }),
    'inLanguage': 'es-UY',
    'potentialAction': {
      '@type': 'SearchAction',
      'target': {
        '@type': 'EntryPoint',
        'urlTemplate': `${siteUrl}/contracts?search={search_term_string}`,
      },
      'query-input': 'required name=search_term_string',
    },
  },
}))
</script>

<template>
  <div>
    <!-- ============ Hero ============
         The thesis is the ledger: money moves constantly, here is what
         moved last. The magnitude rules teach the gold vocabulary on
         first contact, before the reader meets a table. -->
    <section class="hero">
      <div class="hero__inner u-container">
        <div class="hero__pitch">
          <p class="u-eyebrow">
            {{ t('home.eyebrow') }}
          </p>
          <h1 class="u-hero hero__title u-rise">
            {{ t('home.title') }}<br>
            <span class="hero__accent">{{ t('home.titleAccent') }}</span>
          </h1>
          <p class="u-lead hero__lead u-rise u-rise-1">
            {{ t('home.lead', { yearFrom: firstYear }) }}
          </p>

          <form
            class="bigsearch u-fieldring u-rise u-rise-2"
            role="search"
            data-tour="hero-search"
            @submit.prevent="submit"
          >
            <label
              class="u-visually-hidden"
              for="hero-q"
            >
              {{ t('home.searchLabel', { count: formatNumber(contractCount) }) }}
            </label>
            <v-icon
              class="bigsearch__icon"
              size="22"
            >
              mdi-magnify
            </v-icon>
            <input
              id="hero-q"
              v-model="query"
              class="bigsearch__input"
              type="search"
              :placeholder="t('common.searchPlaceholder')"
            >
            <button
              class="bigsearch__go"
              type="submit"
            >
              {{ t('home.searchCta') }}
            </button>
          </form>
          <p class="hero__hint">
            {{ t('home.searchHint') }}
          </p>
        </div>

        <aside
          class="ledger"
          :aria-label="t('home.ledgerTitle')"
        >
          <div class="ledger__head">
            <p class="u-eyebrow">
              {{ t('home.ledgerTitle') }}
            </p>
            <NuxtLink
              :to="localePath('/contracts')"
              class="ledger__all"
            >
              {{ t('common.viewAll') }}
            </NuxtLink>
          </div>
          <ol class="ledger__list">
            <li
              v-for="c in latest"
              :key="c.id"
              class="ledger__row"
            >
              <NuxtLink
                :to="localePath(`/contracts/${c.id}`)"
                class="ledger__link"
              >
                <span class="ledger__text">
                  <span class="ledger__what u-truncate">{{ contractTitle(c) || t('common.contract') }}</span>
                  <span class="ledger__who u-truncate">{{ organismLabel(c.buyer?.id, c.buyer?.name) }}</span>
                </span>
                <MoneyAmount
                  :amount="contractAmount(c)"
                  :currency="contractCurrency(c)"
                  compact
                  size="sm"
                />
              </NuxtLink>
            </li>
          </ol>
          <p class="ledger__foot">
            {{ t('money.scaleHelp') }}
          </p>
        </aside>
      </div>
    </section>

    <!-- ============ Stats ============
         Deliberately no all-time grand total. Four source records
         (one of them 850,000 units of wire fence) carry 27.5% of the reported
         sum on 2026-12-24, so a headline total would be an artefact, not a fact. The
         median says something true and robust instead: half of what the
         state buys is smaller than this. See /about. -->
    <section class="u-container">
      <StatBand
        :columns="4"
        :items="[
          { key: 'contracts', value: formatCount(contractCount), label: t('home.statContracts'), to: localePath('/contracts') },
          { key: 'typical', money: stats?.medianValue ?? null, label: t('home.statTypical') },
          { key: 'suppliers', value: formatNumber(metrics?.totalSuppliers), label: t('home.statSuppliers'), to: localePath('/suppliers') },
          { key: 'buyers', value: formatNumber(metrics?.totalBuyers), label: t('home.statBuyers'), to: localePath('/buyers') },
        ]"
      >
        <template #value="{ item }">
          <MoneyAmount
            v-if="item.money != null"
            :amount="item.money"
            size="xl"
            align="start"
          />
          <template v-else>
            {{ item.value }}
          </template>
        </template>
      </StatBand>
    </section>

    <!-- ============ Spending by year ============ -->
    <section
      v-if="trends.length"
      class="u-container block"
    >
      <div class="block__head">
        <h2>{{ t('home.trendsTitle') }}</h2>
        <p class="block__help">
          {{ t('home.trendsHelp') }}
        </p>
      </div>
      <div class="panel panel--pad">
        <YearBars
          :data="trends"
          :height="170"
          :href-for="(y) => localePath(`/contracts?year=${y}`)"
        />
      </div>
    </section>

    <!-- ============ Who earns / who spends ============ -->
    <section class="u-container cols">
      <div class="block">
        <div class="block__head">
          <h2>{{ t('home.topSuppliersTitle') }}</h2>
          <NuxtLink
            :to="localePath('/suppliers')"
            class="block__all"
          >
            {{ t('common.viewAll') }}
          </NuxtLink>
        </div>
        <ol class="rank">
          <li
            v-for="s in topSuppliers"
            :key="s.id"
            class="rank__row"
          >
            <NuxtLink
              :to="localePath(supplierPath(s.id))"
              class="rank__link"
            >
              <span class="rank__name u-truncate">{{ s.name }}</span>
              <span class="rank__meta">{{ counted('contracts', s.totalContracts) }}</span>
              <MoneyAmount
                :amount="s.totalAmount"
                compact
                size="sm"
              />
            </NuxtLink>
          </li>
        </ol>
      </div>

      <div class="block">
        <div class="block__head">
          <h2>{{ t('home.topBuyersTitle') }}</h2>
          <NuxtLink
            :to="localePath('/buyers')"
            class="block__all"
          >
            {{ t('common.viewAll') }}
          </NuxtLink>
        </div>
        <ol class="rank">
          <li
            v-for="b in topBuyers"
            :key="b.id"
            class="rank__row"
          >
            <NuxtLink
              :to="localePath(`/buyers/${encodeURIComponent(b.id)}`)"
              class="rank__link"
            >
              <span class="rank__name u-truncate">{{ organismLabel(b.id, b.name) }}</span>
              <span class="rank__meta">{{ counted('contracts', b.totalContracts) }}</span>
              <MoneyAmount
                :amount="b.totalAmount"
                compact
                size="sm"
              />
            </NuxtLink>
          </li>
        </ol>
      </div>
    </section>

    <!-- ============ Flags ============ -->
    <section
      v-if="anomalies.length"
      class="u-container block"
    >
      <div class="block__head">
        <h2>{{ t('home.anomaliesTitle') }}</h2>
        <NuxtLink
          :to="localePath('/analytics/unexplained')"
          class="block__all"
        >
          {{ t('common.viewAll') }}
        </NuxtLink>
      </div>
      <p class="block__help block__help--wide">
        {{ t('home.anomaliesHelp') }}
      </p>
      <ul class="flags">
        <li
          v-for="a in anomalies"
          :key="a._id"
          class="flags__row"
        >
          <NuxtLink
            :to="localePath(`/contracts/${a.releaseId}`)"
            class="flags__link"
          >
            <span class="tag tag--alerta">{{ t(`anomalies.severity.${a.severity}`) }}</span>
            <span class="flags__what u-truncate">
              {{ a.metadata?.itemDescription && a.metadata.itemDescription !== 'Unknown'
                ? a.metadata.itemDescription
                : a.metadata?.buyerName }}
            </span>
            <!-- The purchase date, not the detection date. Without it a frozen panel looks
                 identical to a live one — which is exactly how this block sat on the same four
                 flags for months without anyone noticing. -->
            <time
              v-if="flagDate(a)"
              class="flags__when u-mono"
              :datetime="a.sourceDate ?? String(a.sourceYear ?? a.metadata?.year)"
            >{{ flagDate(a) }}</time>
            <MoneyAmount
              :amount="a.detectedValue"
              :currency="a.metadata?.currency"
              compact
              size="sm"
            />
          </NuxtLink>
        </li>
      </ul>
    </section>

    <!-- ============ Sancionadas por Defensa del Consumidor ============
         The State's own consumer agency fined these firms, and the State keeps buying from them.
         Silent when the cross-reference has not been computed. The caveat is not decoration: a
         sanction concerns the firm's conduct toward CONSUMERS and says nothing about whether any
         public contract was irregular. -->
    <section
      v-if="sancionadas.length && sancionesMeta"
      class="u-container block"
    >
      <div class="block__head">
        <h2>{{ t('home.sancionesTitle') }}</h2>
        <NuxtLink
          :to="localePath('/analytics/sanciones')"
          class="block__all"
        >
          {{ t('common.viewAll') }}
        </NuxtLink>
      </div>
      <p class="block__help block__help--wide">
        {{ t('home.sancionesHelp', {
          firms: formatNumber(sancionesMeta.sellingToState),
          total: formatNumber(sancionesMeta.sanctionedFirmsTotal),
        }) }}
      </p>
      <ul class="flags">
        <li
          v-for="f in sancionadas"
          :key="f.rut"
          class="flags__row"
        >
          <NuxtLink
            :to="localePath('/analytics/sanciones')"
            class="flags__link"
          >
            <span class="tag tag--alerta">{{ t('home.sancionesTag', { n: f.sanctions }) }}</span>
            <span class="flags__what u-truncate">
              {{ f.supplierName ?? f.razonSocial }}
            </span>
            <span class="flags__when u-mono">{{ formatNumber(Math.round(f.totalUr)) }} UR</span>
            <MoneyAmount
              :amount="f.totalUyu"
              currency="UYU"
              compact
              size="sm"
            />
          </NuxtLink>
        </li>
      </ul>
    </section>

    <SiteReviews
      v-if="reviewsRes?.data"
      :reviews="reviewsRes.data"
    />

    <section class="u-container source">
      <p class="source__note">
        {{ t('home.sourceNote') }}
        <span v-if="dataAsOf"> · {{ t('footer.lastUpdate', { date: formatDate(dataAsOf) }) }}</span>
      </p>
      <NuxtLink
        :to="localePath('/contracts')"
        class="source__cta"
      >
        {{ t('home.exploreCta') }}
        <v-icon size="18">
          mdi-arrow-right
        </v-icon>
      </NuxtLink>
    </section>
  </div>
</template>

<style scoped>

/* ---- Hero ---- */
.hero {
  border-bottom: 1px solid var(--rule);
  background:
    radial-gradient(1200px 400px at 12% -10%, var(--celeste-wash), transparent 70%),
    var(--surface);
}

.hero__inner {
  display: grid;
  grid-template-columns: minmax(0, 1.05fr) minmax(0, 0.95fr);
  gap: clamp(var(--s-6), 5vw, var(--s-8));
  align-items: center;
  padding-block: clamp(var(--s-7), 7vw, var(--s-9));
}

.hero__title { margin: var(--s-3) 0 0; }

.hero__accent { color: var(--money); }

.hero__lead { margin: var(--s-4) 0 var(--s-6); }

.bigsearch {
  display: flex;
  align-items: center;
  gap: var(--s-2);
  padding: var(--s-2) var(--s-2) var(--s-2) var(--s-4);
  background: var(--surface);
  border: 1px solid var(--rule-strong);
  border-radius: var(--r-full);
  box-shadow: var(--shadow-1);
  transition: border-color var(--dur) var(--ease), box-shadow var(--dur) var(--ease);
}

.bigsearch:focus-within {
  border-color: var(--celeste);
  box-shadow: var(--shadow-2);
}

.bigsearch__icon {
  color: var(--text-muted);
  flex: none;
}

.bigsearch__input {
  flex: 1 1 auto;
  min-width: 0;
  padding: var(--s-2) 0;
  border: 0;
  background: transparent;
  color: var(--text);
  font-family: var(--font-body);
  font-size: var(--t-md);
}

.bigsearch__input::placeholder { color: var(--text-muted); }

.bigsearch__go {
  flex: none;
  padding: var(--s-3) var(--s-5);
  border: 0;
  border-radius: var(--r-full);
  background: var(--ink);
  color: #fff;
  font-family: var(--font-body);
  font-weight: 600;
  font-size: var(--t-sm);
  cursor: pointer;
  transition: background var(--dur) var(--ease);
}

.bigsearch__go:hover { background: var(--ink-3); }

.hero__hint {
  margin: var(--s-3) 0 0;
  font-size: var(--t-sm);
  color: var(--text-muted);
}

/* ---- Ledger ---- */
.ledger {
  background: var(--surface);
  border: 1px solid var(--rule);
  border-radius: var(--r-lg);
  box-shadow: var(--shadow-2);
  overflow: hidden;
}

.ledger__head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--s-3);
  padding: var(--s-4) var(--s-5);
  border-bottom: 1px solid var(--rule);
}

.ledger__all,
.block__all,
.source__cta {
  font-size: var(--t-sm);
  font-weight: 600;
  color: var(--celeste-deep);
  text-decoration: none;
}

.ledger__all:hover,
.block__all:hover { text-decoration: underline; }

/* El encabezado entero abre la lista. Clarity, 29-12-2026: dos visitas tocaron el título sin efecto. */
.block__all::after {
  content: '';
  position: absolute;
  inset: 0;
}

.ledger__list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.ledger__row + .ledger__row { border-top: 1px solid var(--rule); }

.ledger__link {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s-4);
  padding: var(--s-3) var(--s-5);
  text-decoration: none;
  color: inherit;
  transition: background var(--dur) var(--ease);
}

.ledger__link:hover { background: var(--surface-sunken); }

.ledger__text {
  display: flex;
  flex-direction: column;
  min-width: 0;
  gap: 1px;
}

.ledger__what {
  font-size: var(--t-sm);
  font-weight: 600;
}

.ledger__who {
  font-size: var(--t-xs);
  color: var(--text-muted);
}

.ledger__foot {
  margin: 0;
  padding: var(--s-3) var(--s-5);
  border-top: 1px solid var(--rule);
  background: var(--surface-sunken);
  font-size: var(--t-xs);
  color: var(--text-muted);
  line-height: 1.45;
}

/* ---- Blocks ---- */
.block { margin-top: var(--s-8); }

.block__head {
  position: relative;
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--s-4);
  margin-bottom: var(--s-4);
}

.block__help {
  margin: 0 0 var(--s-4);
  font-size: var(--t-sm);
  color: var(--text-muted);
  text-align: right;
}

.block__help--wide {
  max-width: 68ch;
  margin-top: calc(var(--s-3) * -1);
  text-align: left;
}

.panel--pad { padding: var(--s-5); }

.cols {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--s-6);
}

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

.rank__link:hover { background: var(--surface-sunken); }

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

/* ---- Flags ---- */
.flags {
  margin: 0;
  padding: 0;
  list-style: none;
  border: 1px solid var(--rule);
  border-radius: var(--r-lg);
  background: var(--surface);
  overflow: hidden;
}

.flags__row + .flags__row { border-top: 1px solid var(--rule); }

.flags__link {
  display: grid;
  /* tag | what | date | amount */
  grid-template-columns: auto minmax(0, 1fr) auto auto;
  align-items: center;
  gap: var(--s-4);
  padding: var(--s-3) var(--s-4);
  text-decoration: none;
  color: inherit;
  transition: background var(--dur) var(--ease);
}

.flags__link:hover { background: var(--surface-sunken); }

.flags__what {
  font-size: var(--t-sm);
  font-weight: 500;
}

.flags__when {
  font-size: var(--t-xs);
  color: var(--text-muted);
  white-space: nowrap;
}

/* Narrow screens: the row is tag + what + amount, and the date moves under the label rather than
   competing with the money for the same line. */
@media (max-width: 32rem) {
  .flags__link {
    grid-template-columns: auto minmax(0, 1fr) auto;
    row-gap: var(--s-1);
  }

  .flags__when {
    grid-column: 2 / 3;
    grid-row: 2;
  }
}

/* ---- Source ---- */
.source {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--s-4);
  margin-top: var(--s-8);
  padding-top: var(--s-5);
  border-top: 1px solid var(--rule);
}

.source__note {
  margin: 0;
  font-size: var(--t-sm);
  color: var(--text-muted);
}

.source__cta {
  display: inline-flex;
  align-items: center;
  gap: var(--s-2);
}

/* ---- Responsive ---- */
@media (max-width: 1000px) {
  .hero__inner {
    /* `1fr` solo crece con la palabra más larga de la lista de adjudicaciones y desborda el teléfono. */
    grid-template-columns: minmax(0, 1fr);
    gap: var(--s-6);
  }

  .cols { grid-template-columns: minmax(0, 1fr); }
}

@media (max-width: 700px) {
  .block__head { flex-direction: column; align-items: flex-start; gap: var(--s-1); }
  .block__help { text-align: left; }
}

@media (max-width: 640px) {
  .stats {
    grid-template-columns: minmax(0, 1fr);
    margin-top: var(--s-5);
  }

  .bigsearch {
    padding-left: var(--s-3);
    border-radius: var(--r-lg);
  }

  .bigsearch__go { padding-inline: var(--s-4); }

  .rank__link {
    grid-template-columns: minmax(0, 1fr) auto;
    row-gap: var(--s-1);
  }

  .rank__meta { grid-column: 1; grid-row: 2; }
  .rank__link :deep(.money) { grid-column: 2; grid-row: 1 / span 2; }
}
</style>
