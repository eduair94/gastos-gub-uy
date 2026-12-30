<script setup lang="ts">
/**
 * Comparativa de servicios de alertas de licitaciones en Uruguay. Recurso neutral para proveedores del
 * Estado. Las fichas están en ~/data/comparativa-alertas y no las cambia ningún programa. Encima va el control
 * automático (`/api/comparativa/estado`): qué sitio no responde, qué precio cambió y qué servicios nuevos
 * aparecieron. Si el control no está, la página muestra las fichas con su fecha.
 *
 * Los precios son tarifas comerciales, NO gasto público: van en celeste, nunca en oro.
 */
import {
  PROVIDERS, DIMENSIONS, ESTABLISHED, GUIDE, METHODOLOGY, NEUTRALITY, VERIFIED_ON,
  USD_UYU_REF, toPesos,
  type Provider, type Tri, type Currency,
} from '~/data/comparativa-alertas'

const { t, locale } = useI18n()
const localePath = useLocalePath()

type L = 'es' | 'en'
function bi(x: { es: string, en: string }): string {
  return x[locale.value as L] ?? x.es
}

const core = computed(() => PROVIDERS.filter(p => p.group === 'core'))
const opaque = computed(() => PROVIDERS.filter(p => p.group === 'opaque'))
const regional = computed(() => PROVIDERS.filter(p => p.group === 'regional'))
const unverified = computed(() => PROVIDERS.filter(p => p.group === 'unverified'))
const listedCount = PROVIDERS.filter(p => p.group !== 'unverified').length
const byId = new Map(PROVIDERS.map(p => [p.id, p]))

interface LiveService { down: boolean, up: boolean, priceChanged: boolean, newPrices: string[] }
interface FoundService { host: string, url: string, name: string, quote: string, price: string | null, since: string }
const { data: status } = useFetch<{ data: { checkedAt: string | null, usdUyu: number, services: Record<string, LiveService>, found: FoundService[] } }>(
  '/api/comparativa/estado', { key: 'comparativa-estado', retry: 0 },
)
const live = computed(() => status.value?.data ?? null)
const usdRate = computed(() => live.value?.usdUyu ?? USD_UYU_REF)
const found = computed(() => live.value?.found ?? [])
/** El último día en que alguien, persona o programa, controló los datos. */
const checkedOn = computed(() => [VERIFIED_ON, live.value?.checkedAt?.slice(0, 10) ?? ''].sort().at(-1)!)
const shownDay = (iso: string) => iso.slice(0, 10).split('-').reverse().join('-')

/** El precio de la ficha ya no es el que el servicio publica. */
const priceChanged = (p: Provider) => live.value?.services[p.id]?.priceChanged ?? false

/** El aviso corto, para la tabla, la guía y el gráfico. El largo va en la ficha. */
function shortNotice(p: Provider): string {
  if (live.value?.services[p.id]?.down) return t('comparativa.liveDownShort')
  return priceChanged(p) ? t('comparativa.liveSee') : ''
}

/** Lo que el control automático vio distinto de la ficha. Vacío si no hay nada que avisar. */
function liveNotice(p: Provider): string {
  const service = live.value?.services[p.id]
  if (service?.down) return t('comparativa.liveDown')
  if (!service?.priceChanged) return ''
  return service.newPrices.length
    ? t('comparativa.livePriceNew', { prices: service.newPrices.join(', ') })
    : t('comparativa.livePriceGone')
}

// Approximate peso amount for a USD/EUR figure (empty for pesos/unknown). The
// original currency is always shown alongside — this is a clearly-labeled,
// referential conversion, not a claim of an exact price.
function pesoText(amount: number, currency: Currency): string {
  if (amount <= 0 || currency === 'UYU' || currency === 'UNKNOWN') return ''
  return `≈ $U ${formatNumber(toPesos(amount, currency, usdRate.value))}`
}

// One unified entry-price comparison, everything normalized to pesos so USD and
// peso plans sit on the same scale. Cheapest first. The bar's tooltip keeps the
// original price. Core UY-native services with a public paid plan.
const unifiedBars = computed(() =>
  core.value
    .filter(p => p.entryPaid)
    .map(p => ({
      provider: p,
      label: p.name,
      value: toPesos(p.entryPaid!.amount, p.entryPaid!.currency, usdRate.value),
      sub: [p.entryPaid!.text, shortNotice(p)].filter(Boolean).join(' · '),
      color: 'celeste',
    }))
    .sort((a, b) => a.value - b.value),
)

const TEXT_DIMS = new Set(['entryPaid', 'established'])
const matrixHeaders = computed(() => [
  {
    title: t('comparativa.functionLabel'),
    key: 'dimension',
    sortable: false,
    width: 190,
    minWidth: 170,
    align: 'start' as const,
  },
  ...core.value.map(p => ({
    title: p.name,
    key: p.id,
    sortable: false,
    minWidth: 116,
    align: 'center' as const,
  })),
])

const matrixItems = computed(() => DIMENSIONS.map(d => ({
  key: d.key,
  dimension: d,
  ...Object.fromEntries(core.value.map(p => [
    p.id,
    TEXT_DIMS.has(d.key) ? textValue(p, d.key) : triValue(p, d.key),
  ])),
})))

function triValue(p: Provider, key: string): Tri {
  if (key === 'freeTier') return p.hasFreeTier ? 'si' : 'no'
  return p.features[key as keyof Provider['features']]
}
function established(p: Provider): { year: number | null, basis: string } {
  const e = ESTABLISHED[p.id]
  return { year: e?.year ?? null, basis: e ? bi(e.basis) : '' }
}
function textValue(p: Provider, key: string): string {
  if (key === 'established') {
    const y = established(p).year
    return y ? String(y) : t('comparativa.noDate')
  }
  if (key === 'entryPaid') {
    if (!p.entryPaid) return t('comparativa.consultar')
    const approx = pesoText(p.entryPaid.amount, p.entryPaid.currency)
    const text = approx ? `${p.entryPaid.text} (${approx})` : p.entryPaid.text
    return [text, shortNotice(p)].filter(Boolean).join(' · ')
  }
  return ''
}
function triIcon(v: Tri): string {
  return v === 'si' ? 'mdi-check-circle' : v === 'no' ? 'mdi-minus-circle-outline' : 'mdi-help-circle-outline'
}
function triClass(v: Tri): string {
  return v === 'si' ? 'tri tri--yes' : v === 'no' ? 'tri tri--no' : 'tri tri--unk'
}
function triLabel(v: Tri): string {
  return v === 'si'
    ? t('comparativa.tri.yes')
    : v === 'no'
      ? t('comparativa.tri.no')
      : t('comparativa.tri.unknown')
}
function firstCaveat(p: Provider): string {
  return bi(p.caveats?.[0] ?? p.ux)
}

// Las respuestas salen de las fichas: un precio que cambia ahí cambia acá.
const names = (list: Provider[]) =>
  new Intl.ListFormat(locale.value === 'en' ? 'en' : 'es', { type: 'conjunction' }).format(list.map(p => p.name))
const uruguayan = computed(() => [...core.value, ...opaque.value])
const having = (feature: keyof Provider['features']) => names(uruguayan.value.filter(p => p.features[feature] === 'si'))
/** Los uruguayos que responden, del más barato al más caro. Con un precio sin corregir el orden no se sabe: vacío. */
const cheapest = computed(() => core.value.some(priceChanged)
  ? []
  : unifiedBars.value.map(bar => bar.provider).filter(p => !shortNotice(p)))
const lead = computed(() => {
  const from = (feature: 'emailAlerts' | 'aiPliego') => cheapest.value.find(p => p.features[feature] === 'si')?.entryPaid?.text
  const [alerts, ai] = [from('emailAlerts'), from('aiPliego')]
  return [
    t('comparativa.lead', { n: listedCount }),
    alerts && ai ? t('comparativa.leadPrices', { alerts, ai }) : '',
    t('comparativa.leadEnd'),
  ].filter(Boolean).join(' ')
})
const faq = computed(() => {
  const [first, second] = cheapest.value
  return [
    ...(first && second
      ? [{ q: t('comparativa.faq.cheapQ'), a: t('comparativa.faq.cheapA', { first: first.name, firstPrice: first.entryPaid!.text, second: second.name, secondPrice: second.entryPaid!.text }) }]
      : []),
    { q: t('comparativa.faq.freeQ'), a: t('comparativa.faq.freeA', { names: names(core.value.filter(p => p.plans.some(plan => plan.amount === 0 && plan.currency !== 'UNKNOWN'))) }) },
    { q: t('comparativa.faq.coverageQ'), a: t('comparativa.faq.coverageA', { names: having('outsideArce') }) },
    { q: t('comparativa.faq.aiQ'), a: t('comparativa.faq.aiA', { names: having('aiPliego') }) },
    { q: t('comparativa.faq.needQ'), a: t('comparativa.faq.needA') },
    { q: t('comparativa.faq.updateQ'), a: t('comparativa.faq.updateA') },
  ]
})

const orgLd = useOrgLd()
const siteUrl = useRuntimeConfig().public.siteUrl as string
const breadcrumbLd = useBreadcrumbLd([
  { name: t('nav.home'), path: '/' },
  { name: t('nav.llamados'), path: '/llamados' },
  { name: t('nav.comparativa') },
])
const seoParams = computed(() => ({ n: listedCount, year: checkedOn.value.slice(0, 4) }))
const pageUrl = computed(() => `${siteUrl}${localePath('/comparativa')}`)

useSeo(() => ({
  title: t('seo.comparativa.title', seoParams.value),
  description: t('seo.comparativa.description', seoParams.value),
  path: '/comparativa',
  kicker: 'Comparativa',
  jsonLd: [
    breadcrumbLd,
    {
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      'name': t('seo.comparativa.title', seoParams.value),
      'description': t('seo.comparativa.description', seoParams.value),
      'url': pageUrl.value,
      'inLanguage': locale.value === 'en' ? 'en' : 'es-UY',
      'dateModified': checkedOn.value,
      'publisher': orgLd,
      'mainEntity': {
        '@type': 'ItemList',
        'numberOfItems': listedCount,
        'itemListElement': PROVIDERS.filter(p => p.group !== 'unverified').map((p, i) => ({
          '@type': 'ListItem',
          'position': i + 1,
          'item': {
            '@type': 'Service',
            '@id': `${pageUrl.value}#${p.id}`,
            'name': p.name,
            'url': p.url,
            'description': bi(p.coverage),
            'areaServed': 'UY',
            ...(p.entryPaid && !priceChanged(p) ? { offers: { '@type': 'Offer', 'price': p.entryPaid.amount, 'priceCurrency': p.entryPaid.currency } } : {}),
          },
        })),
      },
    },
  ],
}))
</script>

<template>
  <div class="cmp">
    <!-- Hero -->
    <section class="chero">
      <v-container class="chero__in u-container">
        <p class="u-eyebrow">
          {{ t('comparativa.eyebrow') }}
        </p>
        <h1 class="chero__title">
          {{ t('comparativa.title') }}
        </h1>
        <p class="chero__lead">
          {{ lead }}
        </p>
        <p class="chero__verified">
          <v-icon size="15">
            mdi-check-decagram-outline
          </v-icon>
          {{ t('comparativa.verifiedLabel', { date: shownDay(VERIFIED_ON) }) }}<template v-if="live?.checkedAt"> · {{ t('comparativa.autoLabel', { date: shownDay(live.checkedAt) }) }}</template>
        </p>
      </v-container>
    </section>

    <v-container class="u-container cmp__body">
      <!-- Según lo que necesitás: cada motivo es un dato de la ficha -->
      <section class="mb-6 mb-md-8">
        <h2 class="cmp__h ma-0 mb-2">
          {{ t('comparativa.guideTitle') }}
        </h2>
        <p class="cmp__help u-muted ma-0 mb-4">
          {{ t('comparativa.guideHelp') }}
        </p>
        <v-row>
          <v-col
            v-for="need in GUIDE"
            :key="need.id"
            cols="12"
            sm="6"
            lg="4"
          >
            <v-card
              tag="article"
              border
              rounded="md"
              height="100%"
              class="need pa-4"
            >
              <h3>{{ bi(need.need) }}</h3>
              <ul>
                <li
                  v-for="pick in need.picks"
                  :key="pick.providerId"
                >
                  <a :href="`#${pick.providerId}`">{{ byId.get(pick.providerId)!.name }}</a>
                  <span>{{ bi(pick.why) }}</span>
                  <span
                    v-if="shortNotice(byId.get(pick.providerId)!)"
                    class="need__live"
                  >{{ shortNotice(byId.get(pick.providerId)!) }}</span>
                </li>
              </ul>
            </v-card>
          </v-col>
        </v-row>
      </section>

      <!-- Objective matrix -->
      <section class="mb-6 mb-md-8">
        <h2 class="cmp__h ma-0 mb-2">
          {{ t('comparativa.matrixTitle') }}
        </h2>
        <p class="cmp__help u-muted ma-0 mb-4">
          {{ t('comparativa.matrixHelp') }}
        </p>
        <v-card
          border
          class="cmp__tablewrap cmp__matrix"
        >
          <v-data-table
            :headers="matrixHeaders"
            :items="matrixItems"
            item-value="key"
            :items-per-page="-1"
            mobile-breakpoint="md"
            hide-default-footer
          >
            <template #item.dimension="{ item }">
              <span class="cmp__dim">
                {{ bi(item.dimension.label) }}
                <span
                  v-if="item.dimension.help"
                  class="cmp__dimhelp"
                >{{ bi(item.dimension.help) }}</span>
              </span>
            </template>

            <template
              v-for="p in core"
              #[`header.${p.id}`]
              :key="`head-${p.id}`"
            >
              <a :href="`#${p.id}`">{{ p.name }}</a>
            </template>

            <template
              v-for="p in core"
              #[`item.${p.id}`]="{ item }"
              :key="`cell-${p.id}`"
            >
              <v-icon
                v-if="!TEXT_DIMS.has(item.key)"
                :class="triClass(triValue(p, item.key))"
                :aria-label="triLabel(triValue(p, item.key))"
                :title="triLabel(triValue(p, item.key))"
                role="img"
                size="20"
              >
                {{ triIcon(triValue(p, item.key)) }}
              </v-icon>
              <span
                v-else
                class="cmp__cell"
              >{{ textValue(p, item.key) }}</span>
            </template>
          </v-data-table>
        </v-card>
        <p class="cmp__note u-muted ma-0 mt-3">
          {{ t('comparativa.priceCaveat') }}
        </p>
      </section>

      <!-- Unified entry-price comparison, normalized to pesos -->
      <section class="mb-6 mb-md-8">
        <h2 class="cmp__h ma-0 mb-2">
          {{ t('comparativa.chartsTitle') }}
        </h2>
        <ChartBlock
          :title="t('comparativa.chartUnified')"
          :help="t('comparativa.chartHelp')"
          :meta="t('comparativa.chartMeta', { rate: formatDecimal(usdRate) })"
        >
          <InvHBars
            :items="unifiedBars"
            format="money"
            :row-height="36"
          />
        </ChartBlock>
        <p class="cmp__note u-muted ma-0 mt-3">
          {{ t('comparativa.chartNote') }}
        </p>
      </section>

      <!-- Provider cards: core + opaque -->
      <section class="mb-6 mb-md-8">
        <h2 class="cmp__h ma-0 mb-4">
          {{ t('comparativa.providersTitle') }}
        </h2>
        <div class="pcards">
          <v-card
            v-for="p in uruguayan"
            :id="p.id"
            :key="p.id"
            tag="article"
            border
            rounded="md"
            class="pcard pa-4"
          >
            <header class="pcard__head">
              <h3>
                <a
                  :href="p.url"
                  target="_blank"
                  rel="noopener nofollow"
                >{{ p.name }}</a>
              </h3>
              <v-chip
                class="pcard__conf"
                :class="`pcard__conf--${p.confidence}`"
                size="x-small"
              >
                {{ t(`comparativa.confidence.${p.confidence}`) }}
              </v-chip>
            </header>
            <p class="pcard__tag">
              {{ bi(p.tagline) }}
            </p>
            <p class="pcard__focus u-muted">
              {{ bi(p.countryFocus) }}
            </p>
            <p class="pcard__age u-muted">
              <v-icon size="13">
                mdi-calendar-clock
              </v-icon>
              <span>{{ established(p).year ? t('comparativa.onlineSince', { year: established(p).year }) : t('comparativa.noDate') }}</span>
              <span class="pcard__agebasis">· {{ established(p).basis }}</span>
            </p>

            <ul class="pcard__plans mb-3">
              <li
                v-for="pl in p.plans"
                :key="pl.name"
              >
                <span class="pcard__plan">{{ pl.name }}</span>
                <span class="pcard__price">{{ pl.priceText }}</span>
                <span
                  v-if="pesoText(pl.amount, pl.currency)"
                  class="pcard__approx"
                >{{ pesoText(pl.amount, pl.currency) }}</span>
                <span
                  v-if="pl.note"
                  class="pcard__note"
                >{{ bi(pl.note) }}</span>
              </li>
            </ul>
            <p
              v-if="liveNotice(p)"
              class="pcard__live"
            >
              {{ liveNotice(p) }}
            </p>
            <p class="pcard__row">
              <strong>{{ t('comparativa.trialLabel') }}:</strong> {{ bi(p.freeTrial) }}
            </p>

            <div class="d-flex flex-wrap ga-1 mb-3">
              <v-chip
                v-if="p.features.aiPliego === 'si'"
                class="chipf"
                size="x-small"
              >
                {{ t('comparativa.featAi') }}
              </v-chip>
              <v-chip
                v-if="p.features.legalAdvisory === 'si'"
                class="chipf chipf--legal"
                size="x-small"
              >
                {{ t('comparativa.featLegal') }}
              </v-chip>
              <v-chip
                v-if="p.features.bidTooling === 'si'"
                class="chipf"
                size="x-small"
              >
                {{ t('comparativa.featBid') }}
              </v-chip>
              <v-chip
                v-if="p.features.whatsappTelegram === 'si'"
                class="chipf"
                size="x-small"
              >
                WhatsApp
              </v-chip>
              <v-chip
                v-if="p.features.api === 'si'"
                class="chipf"
                size="x-small"
              >
                API
              </v-chip>
            </div>

            <p class="pcard__row">
              <strong>{{ t('comparativa.coverageLabel') }}:</strong> {{ bi(p.coverage) }}
            </p>
            <p class="pcard__row">
              <strong>{{ t('comparativa.howLabel') }}:</strong> {{ bi(p.ux) }}
            </p>
            <p
              v-if="p.features.legalAdvisory === 'si'"
              class="pcard__row"
            >
              <strong>{{ t('comparativa.legalLabel') }}:</strong> {{ bi(p.legalValidation) }}
            </p>

            <ul
              v-if="p.caveats?.length"
              class="pcard__caveats"
            >
              <li
                v-for="(c, i) in p.caveats"
                :key="i"
              >
                {{ bi(c) }}
              </li>
            </ul>

            <p class="pcard__src u-muted">
              {{ t('comparativa.sourcesLabel') }}:
              <a
                v-for="(s, i) in p.sources"
                :key="i"
                :href="s"
                target="_blank"
                rel="noopener nofollow"
              >[{{ i + 1 }}]</a>
            </p>

            <v-btn
              v-if="p.reachable"
              class="mt-3"
              :href="p.url"
              target="_blank"
              rel="noopener nofollow"
              variant="text"
              color="primary"
              size="small"
              append-icon="mdi-open-in-new"
            >
              {{ t('comparativa.visitSiteNamed', { name: p.name }) }}
            </v-btn>
          </v-card>
        </div>
      </section>

      <!-- Regional aggregators -->
      <section class="mb-6 mb-md-8">
        <h2 class="cmp__h ma-0 mb-2">
          {{ t('comparativa.regionalTitle') }}
        </h2>
        <p class="cmp__help u-muted ma-0 mb-4">
          {{ t('comparativa.regionalLead') }}
        </p>
        <v-row>
          <v-col
            v-for="p in regional"
            :key="p.id"
            cols="12"
            sm="6"
          >
            <v-card
              :id="p.id"
              tag="article"
              height="100%"
              border
              rounded="md"
              class="mcard pa-3"
            >
              <h3>
                <a
                  :href="p.url"
                  target="_blank"
                  rel="noopener nofollow"
                >{{ p.name }}</a>
              </h3>
              <p class="u-muted">
                {{ bi(p.countryFocus) }}
              </p>
              <p>{{ bi(p.ux) }}</p>
              <p
                v-for="(c, i) in p.caveats"
                :key="i"
                class="mcard__caveat"
              >
                {{ bi(c) }}
              </p>
              <p
                v-if="liveNotice(p)"
                class="pcard__live"
              >
                {{ liveNotice(p) }}
              </p>
              <p class="mcard__price">
                {{ p.entryPaid ? p.entryPaid.text : t('comparativa.consultar') }}
                <span
                  v-if="p.entryPaid && pesoText(p.entryPaid.amount, p.entryPaid.currency)"
                  class="mcard__approx"
                >{{ pesoText(p.entryPaid.amount, p.entryPaid.currency) }}</span>
              </p>
              <v-btn
                class="mt-1"
                :href="p.url"
                target="_blank"
                rel="noopener nofollow"
                variant="text"
                color="primary"
                size="small"
                append-icon="mdi-arrow-right"
              >
                {{ t('comparativa.visitSite') }}
              </v-btn>
            </v-card>
          </v-col>
        </v-row>
      </section>

      <!-- Lo que encontró el buscador automático y todavía no tiene ficha -->
      <section
        v-if="found.length"
        class="mb-6 mb-md-8"
      >
        <h2 class="cmp__h ma-0 mb-2">
          {{ t('comparativa.foundTitle') }}
        </h2>
        <p class="cmp__help u-muted ma-0 mb-4">
          {{ t('comparativa.foundLead') }}
        </p>
        <v-row>
          <v-col
            v-for="f in found"
            :key="f.host"
            cols="12"
            sm="6"
          >
            <v-card
              tag="article"
              height="100%"
              border
              rounded="md"
              class="mcard pa-3"
            >
              <h3>
                <a
                  :href="f.url"
                  target="_blank"
                  rel="noopener nofollow ugc"
                >{{ f.name }}</a>
              </h3>
              <p class="u-muted">
                {{ f.host }} · {{ t('comparativa.foundSince', { date: shownDay(f.since) }) }}
              </p>
              <p>«{{ f.quote }}»</p>
              <p class="mcard__price">
                {{ f.price ?? t('comparativa.foundNoPrice') }}
              </p>
            </v-card>
          </v-col>
        </v-row>
      </section>

      <!-- No respondieron -->
      <section class="mb-6 mb-md-8">
        <h2 class="cmp__h ma-0 mb-4">
          {{ t('comparativa.unverifiedTitle') }}
        </h2>
        <v-row>
          <v-col
            v-for="p in unverified"
            :key="p.id"
            cols="12"
            md="6"
          >
            <v-card
              :id="p.id"
              border
              rounded="md"
              class="notecard pa-4"
              height="100%"
            >
              <h3>{{ p.name }}</h3>
              <p>{{ firstCaveat(p) }}</p>
              <p v-if="live?.services[p.id]?.up">
                {{ t('comparativa.liveBack', { date: shownDay(live.checkedAt!) }) }}
              </p>
            </v-card>
          </v-col>
        </v-row>
      </section>

      <!-- Preguntas frecuentes -->
      <section class="mb-6 mb-md-8">
        <h2 class="cmp__h ma-0 mb-4">
          {{ t('comparativa.faqTitle') }}
        </h2>
        <CollapsePanel
          v-for="item in faq"
          :key="item.q"
          :title="item.q"
        >
          <p class="cmp__answer">
            {{ item.a }}
          </p>
        </CollapsePanel>
      </section>

      <!-- Methodology + neutrality -->
      <section class="cmp__method mb-6 mb-md-8">
        <h2 class="cmp__h ma-0 mb-2">
          {{ t('comparativa.methodologyTitle') }}
        </h2>
        <v-row>
          <v-col
            cols="12"
            md="6"
          >
            <p>{{ bi(METHODOLOGY) }}</p>
          </v-col>
          <v-col
            cols="12"
            md="6"
          >
            <p>{{ bi(NEUTRALITY) }}</p>
            <p class="cmp__back">
              <NuxtLink :to="localePath('/llamados')">
                {{ t('comparativa.backToLlamados') }}
              </NuxtLink>
            </p>
            <!-- La comparativa hermana. Ahí esta plataforma SÍ está en la tabla, y por eso
                 vive aparte: mezclarlas rompería la neutralidad de ésta. -->
            <p class="cmp__back">
              <NuxtLink :to="localePath('/comparativa-transparencia')">
                {{ t('plataformas.title') }}
              </NuxtLink>
            </p>
          </v-col>
        </v-row>
      </section>
    </v-container>
  </div>
</template>

<style scoped>
.chero { border-bottom: 1px solid var(--rule); padding: var(--s-7) 0 var(--s-6); }
.chero__in { padding-block: 0; }
.chero__title { font-size: var(--t-3xl); line-height: 1.1; margin: var(--s-2) 0 var(--s-3); }
.chero__lead { font-size: var(--t-lg); line-height: 1.5; max-width: 62ch; color: var(--text-muted); }
.chero__verified {
  display: inline-flex; align-items: center; gap: var(--s-1);
  margin-top: var(--s-4); font-family: var(--font-mono); font-size: var(--t-xs);
  text-transform: uppercase; letter-spacing: 0.05em; color: var(--verde);
}
.cmp__body { padding-block: var(--s-6) var(--s-8); }
.cmp__h { font-size: var(--t-xl); }
.cmp__help { max-width: 70ch; }
.cmp__note { max-width: 80ch; font-size: var(--t-xs); }

/* Matrix */
.cmp__tablewrap { overflow: hidden; }
.cmp__matrix :deep(.v-data-table__th) {
  background: var(--surface-sunken);
  font-family: var(--font-mono);
  font-size: var(--t-xs);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
.cmp__matrix :deep(.v-data-table__th a) { color: var(--text); text-decoration: none; }
.cmp__matrix :deep(.v-data-table__th a:hover) { color: var(--celeste-deep); text-decoration: underline; }
.cmp__matrix :deep(.v-data-table__td) { font-size: var(--t-sm); vertical-align: middle; }
.cmp__dim { display: block; text-align: left; font-weight: 600; }
.cmp__dimhelp { display: block; font-weight: 400; font-size: var(--t-xs); color: var(--text-muted); margin-top: 2px; }
.cmp__cell { font-variant-numeric: tabular-nums; }
.tri--yes { color: var(--verde); }
.tri--no { color: var(--text-muted); }
.tri--unk { color: var(--text-muted); opacity: 0.6; }

/* Según lo que necesitás */
.need h3 { font-size: var(--t-base); margin: 0 0 var(--s-2); }
.need ul { list-style: none; margin: 0; padding: 0; }
.need li { padding: var(--s-2) 0; border-top: 1px solid var(--rule); font-size: var(--t-sm); line-height: 1.45; }
.need__live { display: block; color: var(--text-muted); font-size: var(--t-xs); }
.need li a { display: block; color: var(--celeste-deep); font-weight: 600; }

/* Provider cards */
/* Un enlace a una ficha la deja debajo de la barra fija. */
.pcard, .mcard, .notecard { scroll-margin-top: 96px; }
.pcard__head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-start; gap: var(--s-2); }
.pcard__head h3 { font-size: var(--t-lg); margin: 0; }
.pcard__head a { color: var(--text); text-decoration: none; }
.pcard__head a:hover { text-decoration: underline; }
.pcard__conf { flex: 0 0 auto; font-family: var(--font-mono); text-transform: uppercase; letter-spacing: 0.05em; }
.pcard__conf--alta { color: var(--verde); }
.pcard__conf--media { background: var(--celeste-wash); color: var(--celeste-deep); }
.pcard__conf--baja { background: var(--surface-sunken); color: var(--text-muted); }
.pcard__tag { font-size: var(--t-sm); margin: var(--s-2) 0 var(--s-1); }
.pcard__focus { font-size: var(--t-xs); margin: 0 0 var(--s-1); }
.pcard__age { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; font-size: var(--t-xs); margin: 0 0 var(--s-3); }
/* Una ficha por fila, con su texto en dos columnas. En una grilla de dos, la ficha
   más larga dejaba 370px en blanco en la de al lado. */
.pcards { display: grid; gap: var(--s-4); }
@media (min-width: 960px) {
  .pcards > .pcard { columns: 2; column-gap: var(--s-6); }
  .pcard__head { column-span: all; }
  .pcard > * { break-inside: avoid; }
}
.pcard__plans { list-style: none; padding: 0; }
.pcard__plans li { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--s-2); padding: var(--s-1) 0; border-bottom: 1px dashed var(--rule); }
.pcard__plan { font-family: var(--font-mono); font-size: var(--t-xs); text-transform: uppercase; letter-spacing: 0.04em; color: var(--text-muted); min-width: 84px; }
.pcard__price { font-weight: 600; color: var(--celeste-deep); }
.pcard__note { flex-basis: 100%; font-size: var(--t-xs); color: var(--text-muted); }
.pcard__live { margin: 0 0 var(--s-2); padding-left: var(--s-2); border-left: 2px solid var(--celeste); font-size: var(--t-sm); }
.chipf { color: var(--text-muted); }
.chipf--legal { color: var(--verde); font-weight: 600; }
.pcard__row { font-size: var(--t-sm); line-height: 1.45; margin: 0 0 var(--s-2); }
.pcard__caveats { margin: 0 0 var(--s-2); padding-left: var(--s-4); }
.pcard__caveats li { font-size: var(--t-xs); color: var(--text-muted); line-height: 1.4; margin-bottom: var(--s-1); }
.pcard__src { font-size: var(--t-xs); }
.pcard__src a { margin-right: var(--s-1); color: var(--celeste-deep); }

/* Mini cards (regional) */
.mcard h3 { font-size: var(--t-base); margin: 0 0 var(--s-1); }
.mcard h3 a { color: var(--text); text-decoration: none; }
.mcard h3 a:hover { text-decoration: underline; }
.mcard p { font-size: var(--t-sm); line-height: 1.4; margin: 0 0 var(--s-1); }
.mcard p.mcard__caveat { font-size: var(--t-xs); color: var(--text-muted); }
.mcard__price { font-weight: 600; color: var(--celeste-deep); font-size: var(--t-sm); }

/* Notes */
.notecard { border-style: dashed; background: var(--surface-sunken); }
.notecard h3 { font-size: var(--t-base); margin: 0 0 var(--s-2); }
.notecard p { font-size: var(--t-sm); line-height: 1.45; margin: 0 0 var(--s-2); }

/* Method */
.cmp__answer { max-width: 80ch; line-height: 1.6; margin: 0; }
.cmp__method p { line-height: 1.6; margin: 0 0 var(--s-3); }
.cmp__back { margin-top: var(--s-4); }
.cmp__back a { color: var(--celeste-deep); font-weight: 600; }

/* Peso-approx + visit links */
.pcard__approx, .mcard__approx { font-size: var(--t-xs); color: var(--text-muted); font-weight: 400; }

/* Responsive */
.chero__title { font-size: clamp(1.7rem, 6vw, var(--t-3xl)); }
@media (max-width: 959px) {
  .cmp__matrix :deep(.v-table__wrapper > table) { display: block; }
  .cmp__matrix :deep(.v-table__wrapper > table > tbody) {
    display: flex;
    flex-direction: column;
    gap: var(--s-3);
    padding: var(--s-3);
  }
  .cmp__matrix :deep(.v-data-table__tr--mobile) {
    display: block;
    overflow: hidden;
    border: 1px solid var(--rule);
    border-radius: var(--r-md);
    background: var(--surface);
  }
  .cmp__matrix :deep(.v-data-table__tr--mobile > .v-data-table__td) {
    min-height: 0 !important;
    padding: var(--s-2) var(--s-3) !important;
    border: 0 !important;
    border-top: 1px solid var(--rule) !important;
  }
  .cmp__matrix :deep(.v-data-table__tr--mobile > .v-data-table__td:first-child) {
    border-top: 0 !important;
    background: var(--surface-sunken);
  }
  .cmp__matrix :deep(.v-data-table__td-title) {
    flex: 0 0 38%;
    font-family: var(--font-mono);
    font-size: var(--t-xs);
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--text-muted);
  }
  .cmp__matrix :deep(.v-data-table__td-value) {
    min-width: 0;
    overflow-wrap: anywhere;
    text-align: right;
  }
  .cmp__matrix .cmp__dim { text-align: right; }
}

@media (max-width: 640px) {
  .chero { padding: var(--s-6) 0 var(--s-5); }
  .chero__lead { font-size: var(--t-base); }
  .cmp__body { padding-block: var(--s-5) var(--s-7); }
}
</style>
