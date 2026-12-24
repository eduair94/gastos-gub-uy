<script setup lang="ts">
/**
 * Cuentas públicas — what the State collects, what it spends, and how much of that this site shows.
 *
 * Every other page starts from the purchasing record. That record has no income and it is only a part
 * of the spending, so a reader could take its total for the budget. This page puts the record inside
 * the full accounts (MEF, cash basis) and states the share.
 *
 * All the arithmetic lives in shared/public-accounts.ts. Amounts arrive in millions of pesos.
 */
import type { Coverage, PublicAccountsFile, PublicAccountsYear, PublicSpendingSummary } from '#shared/public-accounts'

type AccountsYear = PublicAccountsYear & {
  partial: boolean
  gdpNominalUyu: number | null
  spending: PublicSpendingSummary
  coverage: Coverage | null
}

const { t, locale } = useI18n()
const localePath = useLocalePath()
const route = useRoute()
const router = useRouter()
const siteUrl = useRuntimeConfig().public.siteUrl as string

const { data: res, error } = await useFetch<{ data: { source: PublicAccountsFile['source'], gdpSource: { name: string, url: string }, years: AccountsYear[] } }>('/api/analytics/public-accounts')

const years = computed(() => res.value?.data?.years ?? [])
const source = computed(() => res.value?.data?.source ?? null)
const gdpSource = computed(() => res.value?.data?.gdpSource ?? null)

// ---- Year ------------------------------------------------------------------
const lastComplete = computed(() => years.value.findLast(y => !y.partial)?.year ?? null)
const yearParam = ref(typeof route.query.year === 'string' ? route.query.year : '')
const selected = computed(() =>
  years.value.find(y => String(y.year) === yearParam.value)
  ?? years.value.find(y => y.year === lastComplete.value)
  ?? null)
const yearModel = computed<string>({
  get: () => String(selected.value?.year ?? ''),
  set: (v) => { yearParam.value = v },
})
const yearItems = computed(() => years.value
  .map(y => ({ value: String(y.year), title: y.partial ? t('cuentas.partialOpt', { year: y.year, n: y.months }, y.months) : String(y.year) }))
  .reverse())
watch(yearParam, (v) => {
  router.replace({ query: { ...route.query, year: v && v !== String(lastComplete.value) ? v : undefined }, hash: route.hash })
})

// ---- Formatting ------------------------------------------------------------
const uyu = (millions: number): number => millions * 1e6
function pct(v: number, digits = 0): string {
  const n = new Intl.NumberFormat(locale.value === 'en' ? 'en-US' : 'es-UY', { maximumFractionDigits: digits })
  return `${n.format(v * 100)}%`
}

// ---- Headline --------------------------------------------------------------
const facts = computed(() => {
  const y = selected.value
  if (!y) return []
  return [
    { key: 'ingresos', label: t('cuentas.kpi.ingresos', { year: y.year }), hint: t('cuentas.kpi.gcHint'), money: uyu(y.gc.ingresos) },
    { key: 'egresos', label: t('cuentas.kpi.egresos', { year: y.year }), hint: t('cuentas.kpi.gcHint'), money: uyu(y.gc.egresos) },
    { key: 'resultado', label: t('cuentas.kpi.resultado', { year: y.year }), hint: t('cuentas.kpi.resultadoHint'), money: uyu(y.gc.resultado) },
    {
      key: 'cobertura',
      label: t('cuentas.kpi.cobertura'),
      hint: y.coverage ? t('cuentas.kpi.coberturaHint', { total: pct(y.coverage.ofTotal) }) : t('cuentas.kpi.coberturaNone'),
      value: y.coverage ? pct(y.coverage.ofPurchasable) : '—',
    },
  ]
})

// ---- Coverage --------------------------------------------------------------
const sliceBars = computed(() => (selected.value?.spending.slices ?? []).map(s => ({
  label: `${t(`cuentas.slice.${s.key}`)} · ${pct(s.share)}`,
  value: uyu(s.amount),
  // Gold is money the site can show. The rest of the bars stay neutral.
  color: s.key === 'compras' ? 'gold' : 'neutral',
})))

const covered = computed(() => years.value.filter(y => y.coverage))
const coverageSeries = computed(() => [
  { label: t('cuentas.cobertura.ofPurchasable'), values: covered.value.map(y => y.coverage!.ofPurchasable), colorVar: 'celeste-deep', fallback: '#37658f' },
  { label: t('cuentas.cobertura.ofTotal'), values: covered.value.map(y => y.coverage!.ofTotal), colorVar: 'text-muted', fallback: '#536672', dashed: true },
])

// ---- Income ----------------------------------------------------------------
const INCOME_KEYS = ['dgi', 'bps', 'aportesEmpresas', 'comercioExterior', 'libreDisponibilidad', 'otrosIngresos'] as const
const TAX_KEYS = ['iva', 'irpf', 'irae', 'imesi', 'patrimonio', 'iass', 'irnr', 'otros'] as const

function bars(keys: readonly string[], amounts: Record<string, number>, total: number, prefix: string) {
  return keys
    .map(k => ({ label: `${t(`${prefix}.${k}`)} · ${pct((amounts[k] ?? 0) / total)}`, value: uyu(amounts[k] ?? 0) }))
    .filter(b => b.value > 0)
    .sort((a, b) => b.value - a.value)
}
const incomeBars = computed(() => selected.value ? bars(INCOME_KEYS, selected.value.gc, selected.value.gc.ingresos, 'cuentas.income') : [])
const taxBars = computed(() => selected.value ? bars(TAX_KEYS, selected.value.dgi, selected.value.dgi.bruto, 'cuentas.tax') : [])

// Twenty years of current pesos only show inflation, so the long series is read against GDP.
const overGdp = computed(() => years.value.filter(y => y.gdpNominalUyu && !y.partial))
const gdpSeries = computed(() => [
  { label: t('cuentas.series.ingresos'), values: overGdp.value.map(y => uyu(y.gc.ingresos) / y.gdpNominalUyu!), colorVar: 'celeste-deep', fallback: '#37658f' },
  { label: t('cuentas.series.egresos'), values: overGdp.value.map(y => uyu(y.gc.egresos) / y.gdpNominalUyu!), colorVar: 'alerta', fallback: '#b2423b' },
])

// ---- Sources ---------------------------------------------------------------
const sources = computed(() => source.value && gdpSource.value
  ? [
      { outlet: 'MEF', title: t('cuentas.sources.mef', { month: source.value.lastMonth }), url: source.value.file, date: source.value.readAt },
      { outlet: 'MEF', title: t('cuentas.sources.mefPage'), url: source.value.page },
      { outlet: 'OCDS', title: t('cuentas.sources.ocds'), url: 'https://catalogodatos.gub.uy' },
      { outlet: gdpSource.value.name, title: t('cuentas.sources.gdp'), url: gdpSource.value.url },
    ]
  : [])

const orgLd = useOrgLd()
useSeo(() => ({
  title: t('seo.cuentas.title'),
  description: t('seo.cuentas.description'),
  path: '/analytics/cuentas-publicas',
  kicker: 'Análisis',
  jsonLd: [
    {
      '@context': 'https://schema.org',
      '@type': 'Dataset',
      'name': t('seo.cuentas.title'),
      'description': t('seo.cuentas.description'),
      'creator': orgLd,
      'isAccessibleForFree': true,
      'url': `${siteUrl}/analytics/cuentas-publicas`,
      'isBasedOn': source.value?.page,
      'temporalCoverage': source.value ? `1999-01/${source.value.lastMonth}` : undefined,
    },
    orgLd,
  ],
}))
</script>

<template>
  <div class="cp">
    <header class="cp-hero">
      <div class="u-container">
        <p class="cp-kicker">
          {{ t('cuentas.kicker') }}
        </p>
        <h1>{{ t('cuentas.title') }}</h1>
        <p class="cp-dek">
          {{ t('cuentas.dek') }}
        </p>
      </div>
    </header>

    <div class="u-container cp-body">
      <StatePanel
        v-if="error || !selected"
        :title="t('errors.generic.title')"
        :body="t('errors.generic.body')"
      />

      <template v-else>
        <section>
          <v-select
            v-model="yearModel"
            :items="yearItems"
            item-title="title"
            item-value="value"
            density="compact"
            variant="outlined"
            hide-details
            class="cp-year"
            :label="t('cuentas.yearLabel')"
          />
          <StatBand
            :items="facts"
            :columns="4"
          >
            <template #value="{ item }">
              <MoneyAmount
                v-if="item.money != null"
                :amount="item.money"
                currency="UYU"
                size="lg"
                align="start"
                compact
              />
              <template v-else>
                {{ item.value }}
              </template>
            </template>
          </StatBand>
          <p
            v-if="selected.partial"
            class="cp-note"
          >
            {{ t('cuentas.partialNote', { year: selected.year, n: selected.months }, selected.months) }}
          </p>
        </section>

        <section
          id="cobertura"
          class="cp-sec"
        >
          <h2 class="cp-h2">
            {{ t('cuentas.cobertura.title') }}
          </h2>
          <p class="cp-p">
            {{ t('cuentas.cobertura.intro') }}
          </p>
          <p
            v-if="selected.coverage"
            class="cp-p"
          >
            <i18n-t
              keypath="cuentas.cobertura.result"
              tag="span"
            >
              <template #year>
                {{ selected.year }}
              </template>
              <template #visible>
                <strong>{{ formatMoney(uyu(selected.coverage.visible), 'UYU', { compact: true }) }}</strong>
              </template>
              <template #purchasable>
                {{ formatMoney(uyu(selected.spending.purchasable), 'UYU', { compact: true }) }}
              </template>
              <template #ofPurchasable>
                <strong>{{ pct(selected.coverage.ofPurchasable) }}</strong>
              </template>
              <template #ofTotal>
                <strong>{{ pct(selected.coverage.ofTotal) }}</strong>
              </template>
            </i18n-t>
          </p>
          <p
            v-else
            class="cp-p"
          >
            {{ t('cuentas.kpi.coberturaNone') }}
          </p>

          <div class="cp-grid2">
            <ChartBlock
              :title="t('cuentas.cobertura.slicesTitle', { year: selected.year })"
              :help="t('cuentas.cobertura.slicesHelp', { total: formatMoney(uyu(selected.spending.total), 'UYU', { compact: true }) })"
              framed
              :level="3"
            >
              <InvHBars
                :items="sliceBars"
                format="money"
                :label="t('cuentas.cobertura.slicesTitle', { year: selected.year })"
              />
            </ChartBlock>
            <ChartBlock
              :title="t('cuentas.cobertura.seriesTitle')"
              :help="t('cuentas.cobertura.seriesHelp')"
              :scroll="false"
              framed
              :level="3"
            >
              <TrendLines
                :labels="covered.map(y => String(y.year))"
                :series="coverageSeries"
                format="pct"
                :height="260"
                :label="t('cuentas.cobertura.seriesTitle')"
              />
            </ChartBlock>
          </div>

          <div class="panel panel--pad">
            <h3 class="cp-h3">
              {{ t('cuentas.limits.title') }}
            </h3>
            <ul class="cp-list">
              <li>{{ t('cuentas.limits.universe') }}</li>
              <li>{{ t('cuentas.limits.cash') }}</li>
              <li>{{ t('cuentas.limits.feed') }}</li>
              <li>{{ t('cuentas.limits.double') }}</li>
            </ul>
          </div>
        </section>

        <section
          id="ingresos"
          class="cp-sec"
        >
          <h2 class="cp-h2">
            {{ t('cuentas.ingresos.title') }}
          </h2>
          <p class="cp-p">
            {{ t('cuentas.ingresos.intro') }}
          </p>

          <div class="cp-grid2">
            <ChartBlock
              :title="t('cuentas.ingresos.sourcesTitle', { year: selected.year })"
              :help="t('cuentas.ingresos.sourcesHelp')"
              framed
              :level="3"
            >
              <InvHBars
                :items="incomeBars"
                format="money"
                :label="t('cuentas.ingresos.sourcesTitle', { year: selected.year })"
              />
            </ChartBlock>
            <ChartBlock
              :title="t('cuentas.ingresos.taxesTitle', { year: selected.year })"
              :help="t('cuentas.ingresos.taxesHelp', { refunds: formatMoney(uyu(selected.dgi.devoluciones), 'UYU', { compact: true }) })"
              framed
              :level="3"
            >
              <InvHBars
                :items="taxBars"
                format="money"
                :label="t('cuentas.ingresos.taxesTitle', { year: selected.year })"
              />
            </ChartBlock>
          </div>

          <ChartBlock
            :title="t('cuentas.series.title')"
            :help="t('cuentas.series.help')"
            :scroll="false"
            framed
            :level="3"
          >
            <TrendLines
              :labels="overGdp.map(y => String(y.year))"
              :series="gdpSeries"
              format="pct"
              :height="300"
              :label="t('cuentas.series.title')"
            />
          </ChartBlock>
        </section>

        <SourceList
          :title="t('cuentas.sources.title')"
          :sources="sources"
        >
          <template #footer>
            {{ t('cuentas.sources.footer') }}
            <NuxtLink :to="localePath('/analytics/evolucion-gasto')">
              {{ t('nav.evolucion') }}
            </NuxtLink>
          </template>
        </SourceList>
      </template>
    </div>
  </div>
</template>

<style scoped>
.cp-hero {
  padding-block: var(--s-7) var(--s-5);
  border-bottom: 1px solid var(--rule);
}

.cp-kicker {
  margin: 0 0 var(--s-2);
  font-family: var(--font-mono);
  font-size: var(--t-xs);
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--text-muted);
}

.cp-hero h1 {
  margin: 0;
  font-size: var(--t-3xl);
  line-height: 1.04;
}

.cp-dek {
  margin: var(--s-3) 0 0;
  max-width: 68ch;
  line-height: 1.55;
  color: var(--text-muted);
}

.cp-body {
  display: grid;
  gap: var(--s-7);
  padding-block: var(--s-6) var(--s-8);
  min-width: 0;
}

.cp-year { max-width: 16rem; }

.cp-note {
  margin: var(--s-3) 0 0;
  font-size: var(--t-sm);
  color: var(--text-muted);
}

.cp-sec {
  display: grid;
  gap: var(--s-4);
  min-width: 0;
  scroll-margin-top: calc(var(--header-h) + var(--s-4));
}

.cp-h2 {
  margin: 0;
  font-size: var(--t-xl);
  line-height: 1.1;
}

.cp-h3 {
  margin: 0 0 var(--s-3);
  font-size: var(--t-md);
}

.cp-p {
  margin: 0;
  max-width: 72ch;
  line-height: 1.6;
}

.cp-grid2 {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 26rem), 1fr));
  gap: var(--s-5);
  min-width: 0;
}

.cp-list {
  display: grid;
  gap: var(--s-2);
  max-width: 76ch;
  margin: 0;
  padding-left: var(--s-5);
  font-size: var(--t-sm);
  line-height: 1.5;
  color: var(--text-muted);
}
</style>
