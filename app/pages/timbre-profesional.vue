<script setup lang="ts">
/**
 * Cuánto vale el timbre profesional, por acto y por año.
 *
 * Los valores salen de shared/timbre-values.ts, la misma tabla que usa el detector de anomalías
 * para revisar cada timbre que compra el Estado. Una sola carga por año actualiza las dos cosas.
 *
 * En diciembre la Caja de Profesionales publica los valores del año siguiente. La página muestra
 * los dos años a la vez y dice cuál rige hoy: el título no puede prometer un valor que todavía
 * no se cobra.
 */
import type { DataColumn } from '~/components/DataTable.vue'
import { TIMBRE_ACTS, TIMBRE_SECTIONS, type TimbreAct } from '#shared/timbre-acts'
import { TIMBRE_HISTORICAL_SOURCE_URL, TIMBRE_SOURCE_URL } from '#shared/timbre-values'
import { TIMBRE_YEARS, timbreValueOf, timbreValues, timbreYears } from '~/utils/timbre-table'

const { t } = useI18n()
const localePath = useLocalePath()

// Lo decide el servidor y viaja en el payload: si no, a medianoche del 31 el HTML y la hidratación
// podrían nombrar años distintos.
const years = useState('timbre-years', () => timbreYears(new Date()))
const latest = computed(() => years.value.latest)
const previous = computed(() => years.value.previous)

const byId = Object.fromEntries(TIMBRE_ACTS.map(a => [a.id, a])) as Record<string, TimbreAct>
const valueOf = (id: string, year: number) => formatMoney(timbreValueOf(byId[id]!, year))

const yearLabel = (year: number) => (year === years.value.inForce ? t('timbre.col.inForce', { year }) : String(year))

const actCols = computed<DataColumn[]>(() => [
  { key: 'act', label: t('timbre.col.act'), primary: true },
  { key: 'previous', label: yearLabel(previous.value), align: 'end', mono: true, width: '9rem' },
  { key: 'latest', label: yearLabel(latest.value), align: 'end', mono: true, width: '9rem' },
])

const sections = computed(() => TIMBRE_SECTIONS.map(key => ({
  key,
  rows: TIMBRE_ACTS.filter(a => a.section === key).map(a => ({
    id: a.id,
    isMaximum: Boolean(a.isMaximum),
    previous: formatMoney(timbreValueOf(a, previous.value)),
    latest: formatMoney(timbreValueOf(a, latest.value)),
  })),
})))

/** Hasta 2025 había un valor por semestre. Se muestran los dos sólo cuando difieren. */
function yearCell(year: number, grupo: number): string {
  const v = timbreValues(year, grupo)
  if (!v) return '—'
  return v[0] === v[1] ? formatMoney(v[0]) : `${formatMoney(v[0])} / ${formatNumber(v[1])}`
}
const historyCols = computed<DataColumn[]>(() => [
  { key: 'year', label: t('timbre.col.year'), primary: true, mono: true, width: '6rem' },
  { key: 'general', label: t('timbre.history.general'), align: 'end', mono: true },
  { key: 'certificado', label: t('timbre.history.certificado'), align: 'end', mono: true },
  { key: 'receta', label: t('timbre.history.receta'), align: 'end', mono: true },
  { key: 'cirugia', label: t('timbre.history.cirugia'), align: 'end', mono: true },
])
const historyRows = TIMBRE_YEARS.map(year => ({
  year,
  general: yearCell(year, 1),
  certificado: yearCell(year, 2),
  receta: yearCell(year, 3),
  cirugia: yearCell(year, 7),
}))

const faq = computed(() => {
  const params = {
    latest: latest.value,
    previous: previous.value,
    general: valueOf('escrito', latest.value),
    generalPrev: valueOf('escrito', previous.value),
    certificado: valueOf('certificadoMedico', latest.value),
    certificadoPrev: valueOf('certificadoMedico', previous.value),
    receta: valueOf('receta', latest.value),
    recetaPrev: valueOf('receta', previous.value),
    activo: valueOf('activoFiscal', latest.value),
  }
  return ['value', 'when', 'irpf', 'medical', 'balance'].map(key => ({
    key,
    q: t(`timbre.faq.${key}.q`, params),
    a: t(`timbre.faq.${key}.a`, params),
  }))
})

/** Lo que el Estado lleva gastado en timbres. La página sirve igual si la API no responde. */
const { data: productRes } = await useFetch<any>('/api/analytics/products', { query: { codes: '10233' } })
const bought = computed<any | null>(() => productRes.value?.data?.products?.[0] ?? null)

const sources = computed(() => [
  { outlet: 'Caja de Profesionales Universitarios', title: t('timbre.sources.cjppu'), url: TIMBRE_HISTORICAL_SOURCE_URL },
  { outlet: 'Dirección General Impositiva', title: t('timbre.sources.dgi'), url: TIMBRE_SOURCE_URL },
  { outlet: 'IMPO', title: t('timbre.sources.ley'), url: 'https://www.impo.com.uy/bases/leyes/17738-2004' },
])

const seoParams = computed(() => ({
  latest: latest.value,
  previous: previous.value,
  general: valueOf('escrito', latest.value),
  generalPrev: valueOf('escrito', previous.value),
}))

const breadcrumbLd = useBreadcrumbLd([
  { name: t('nav.home'), path: '/' },
  { name: t('nav.timbre') },
])

useSeo(() => ({
  title: t('seo.timbre.title', seoParams.value),
  description: t('seo.timbre.description', seoParams.value),
  path: '/timbre-profesional',
  kicker: t('nav.timbre'),
  stat: seoParams.value.general,
  jsonLd: [
    breadcrumbLd,
    {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      'mainEntity': faq.value.map(f => ({
        '@type': 'Question',
        'name': f.q,
        'acceptedAnswer': { '@type': 'Answer', 'text': f.a },
      })),
    },
  ],
}))
</script>

<template>
  <div>
    <v-sheet
      class="hero"
      tag="header"
    >
      <div class="u-container">
        <div class="hero__in">
          <h1 class="hero__title">
            {{ t('timbre.title', { latest, previous }) }}
          </h1>
          <p class="hero__dek">
            {{ t('timbre.lead', seoParams) }}
          </p>
        </div>
      </div>
    </v-sheet>

    <div class="u-container page">
      <section
        v-for="s in sections"
        :key="s.key"
        class="block"
      >
        <h2 class="block__h">
          {{ t(`timbre.section.${s.key}`) }}
        </h2>
        <DataTable
          :columns="actCols"
          :rows="s.rows"
          :row-key="r => r.id"
          min-width="560px"
        >
          <template #cell:act="{ row }">
            <span class="act">{{ t(`timbre.act.${row.id}.name`) }}</span>
            <span class="act__note">{{ t(`timbre.act.${row.id}.note`) }}</span>
          </template>
          <template #cell:previous="{ row }">
            <span class="amount">{{ row.isMaximum ? t('timbre.max', { value: row.previous }) : row.previous }}</span>
          </template>
          <template #cell:latest="{ row }">
            <span class="amount">{{ row.isMaximum ? t('timbre.max', { value: row.latest }) : row.latest }}</span>
          </template>
        </DataTable>
      </section>

      <section class="block">
        <h2 class="block__h">
          {{ t('timbre.faqTitle') }}
        </h2>
        <dl class="faq">
          <div
            v-for="f in faq"
            :key="f.key"
          >
            <dt class="faq__q">
              {{ f.q }}
            </dt>
            <dd class="faq__a">
              {{ f.a }}
            </dd>
          </div>
        </dl>
      </section>

      <section
        v-if="bought"
        class="block"
      >
        <h2 class="block__h">
          {{ t('timbre.state.title') }}
        </h2>
        <p class="prose">
          {{ t('timbre.state.body', {
            contracts: formatNumber(bought.contractCount),
            buyers: formatNumber(bought.buyerCount),
            total: formatMoney(bought.totalUYU, 'UYU', { compact: true }),
          }) }}
        </p>
        <p class="prose">
          {{ t('timbre.state.check') }}
        </p>
        <v-btn
          :to="localePath('/products/10233')"
          variant="outlined"
          color="primary"
          append-icon="mdi-arrow-right"
        >
          {{ t('timbre.state.link') }}
        </v-btn>
      </section>

      <!-- Antes de la serie: en un teléfono la tabla apilada mide 7.000 px y las fuentes quedaban enterradas. -->
      <SourceList
        class="block"
        :title="t('timbre.sources.title')"
        :sources="sources"
      />

      <section class="block">
        <h2 class="block__h">
          {{ t('timbre.history.title', { from: TIMBRE_YEARS.at(-1), to: latest }) }}
        </h2>
        <p class="prose">
          {{ t('timbre.history.dek') }}
        </p>
        <DataTable
          :columns="historyCols"
          :rows="historyRows"
          :row-key="r => r.year"
          min-width="640px"
        />
      </section>
    </div>
  </div>
</template>

<style scoped lang="scss">
.hero { background: var(--ink); color: var(--paper); padding-block: var(--s-7) var(--s-6); }
.hero__in { max-width: 46rem; }
.hero__title { font-family: var(--font-display); margin: 0 0 var(--s-3); }
.hero__dek { margin: 0; opacity: 0.85; }

/* `padding-block`, nunca el atajo `padding`: este elemento también lleva `.u-container`. */
.page { padding-block: var(--s-7) var(--s-9); }
.block + .block { margin-top: var(--s-8); }
.block__h { font-size: var(--t-lg); margin: 0 0 var(--s-3); }

.act { display: block; font-weight: 600; }
.act__note { display: block; margin-top: var(--s-1); font-size: var(--t-xs); color: var(--text-muted); max-width: 62ch; }
.amount { color: var(--money); font-weight: 600; white-space: nowrap; }

.prose { margin: 0 0 var(--s-4); max-width: 62ch; }

.faq { display: grid; gap: var(--s-5); margin: 0; max-width: 62ch; }
.faq__q { font-weight: 600; }
.faq__a { margin: var(--s-1) 0 0; color: var(--text-muted); }
</style>
