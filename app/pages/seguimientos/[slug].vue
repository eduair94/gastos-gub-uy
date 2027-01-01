<script setup lang="ts">
/**
 * Un tema político: la pregunta, la respuesta corta, la cronología y lo que falta saber.
 *
 * La cronología la arma el código con textos literales. Un titular es del medio que lo publicó: sale en su
 * idioma, con su enlace y sin resumen nuestro. Una página automática lo avisa arriba.
 */
import type { Tracking, TrackingEvent } from '#shared/types/tracking'

type Detail = Omit<Tracking, 'events' | 'corrections' | 'openedAt' | 'lastEventAt'> & {
  openedAt: string
  lastEventAt: string
  outletCount: number
  events: (Omit<TrackingEvent, 'date'> & { date: string })[]
  corrections: { date: string, text: Tracking['title'] }[]
}

const route = useRoute()
const { t, locale } = useI18n()
const { counted } = useCounted()
const localePath = useLocalePath()
const feedback = useFeedbackDialog()

const slug = computed(() => String(route.params.slug ?? ''))
const lang = computed<'es' | 'en'>(() => (locale.value === 'en' ? 'en' : 'es'))

const { data: res, error } = await useFetch<{ data: Detail }>(() => `/api/seguimientos/${encodeURIComponent(slug.value)}`)
// Un fallo transitorio de la API sale como 5xx, no como 404. Ver app/utils/fetch-error.ts.
throwDetailFetchError(error.value, !!res.value?.data, 'Seguimiento no encontrado')
const tracking = computed(() => res.value?.data)
/** Un tema automático lleva el título del documento, en español. No tiene una pregunta aparte. */
const isAuto = computed(() => tracking.value?.origin === 'automatico')

/** Los primeros hechos quedan a la vista y el resto se abre. */
const FIRST = 12
const recent = computed(() => tracking.value?.events.slice(0, FIRST) ?? [])
const older = computed(() => tracking.value?.events.slice(FIRST) ?? [])

const orgLd = useOrgLd()
useSeo(() => ({
  title: t('seo.tracking.title', { title: tracking.value?.title[lang.value] ?? '' }),
  description: `${isAuto.value ? '' : `${tracking.value?.question[lang.value] ?? ''} `}${tracking.value?.summary[lang.value] ?? ''}`.slice(0, 300),
  path: `/seguimientos/${slug.value}`,
  kicker: t('trackings.eyebrow'),
  type: 'article',
  jsonLd: {
    '@context': 'https://schema.org',
    '@type': 'Article',
    'headline': tracking.value?.title[lang.value] ?? '',
    'datePublished': tracking.value?.openedAt,
    'dateModified': tracking.value?.lastEventAt,
    'isPartOf': orgLd,
  },
}))
</script>

<template>
  <div v-if="tracking">
    <section class="phero">
      <div class="phero__in u-container">
        <NuxtLink
          class="phero__back"
          :to="localePath('/seguimientos')"
        >
          <v-icon size="14">
            mdi-arrow-left
          </v-icon>
          {{ t('trackings.back') }}
        </NuxtLink>
        <p class="u-eyebrow phero__eyebrow">
          {{ t('trackings.eyebrow') }} · {{ isAuto ? t('trackings.autoShort') : tracking.title[lang] }}
        </p>
        <h1
          class="phero__title"
          :lang="isAuto ? 'es' : undefined"
        >
          {{ tracking.question[lang] }}
        </h1>
        <p class="phero__lead">
          {{ tracking.summary[lang] }}
        </p>
        <p class="phero__meta">
          {{ t('trackings.lastEvent', { date: formatDate(tracking.lastEventAt) }) }} · {{ counted('events', tracking.events.length) }} · {{ counted('outlets', tracking.outletCount) }}
          <template v-if="tracking.status === 'cerrado'">
            · {{ t('trackings.closedLong') }}
          </template>
        </p>
      </div>
    </section>

    <div class="u-container trk">
      <CollapsePanel
        v-if="isAuto"
        class="trk__auto"
        size="sm"
        plain
      >
        <template #title>
          <span class="trk__auto-title">
            <v-icon size="18">
              mdi-robot-outline
            </v-icon>
            {{ t('trackings.autoTitle') }}
          </span>
        </template>
        <p class="trk__auto-text">
          {{ t('trackings.autoNotice') }}
        </p>
      </CollapsePanel>

      <aside class="trk__side">
        <v-card
          v-if="tracking.quotes.length"
          class="box"
          border
        >
          <h2 class="box__h">
            {{ t('trackings.lawTitle') }}
          </h2>
          <figure
            v-for="quote in tracking.quotes"
            :key="quote.cite"
            class="law"
          >
            <figcaption class="law__cite">
              {{ quote.cite }}
            </figcaption>
            <blockquote lang="es">
              «{{ quote.text }}»
            </blockquote>
            <p
              v-if="quote.note"
              class="law__note"
            >
              {{ quote.note[lang] }}
            </p>
            <a
              class="link"
              :href="quote.source.url"
              target="_blank"
              rel="noopener"
            >{{ quote.source.name }}</a>
          </figure>
        </v-card>

        <v-card
          class="box"
          border
        >
          <h2 class="box__h">
            {{ t('trackings.unknownTitle') }}
          </h2>
          <ul class="box__list">
            <li
              v-for="item in tracking.unknowns"
              :key="item.es"
            >
              {{ item[lang] }}
            </li>
          </ul>
          <button
            type="button"
            class="link"
            @click="feedback.open('bug', 'tracking')"
          >
            {{ t('trackings.report') }}
          </button>
        </v-card>

        <v-card
          v-if="tracking.corrections.length"
          class="box"
          border
        >
          <h2 class="box__h">
            {{ t('trackings.correctionsTitle') }}
          </h2>
          <ul class="box__list">
            <li
              v-for="c in tracking.corrections"
              :key="c.date + c.text.es"
            >
              {{ formatDate(c.date) }}. {{ c.text[lang] }}
            </li>
          </ul>
        </v-card>
      </aside>

      <section class="trk__main">
        <h2 class="trk__h">
          {{ t('trackings.timelineTitle') }}
        </h2>
        <p class="trk__help">
          {{ t('trackings.timelineHelp') }}
        </p>
        <TrackingTimeline :events="recent" />
        <CollapsePanel
          v-if="older.length"
          :title="t('trackings.older', { n: older.length }, older.length)"
        >
          <TrackingTimeline :events="older" />
        </CollapsePanel>
      </section>
    </div>
  </div>
</template>

<style scoped>
.phero { background: var(--ink); color: var(--ink-fg); border-bottom: 1px solid var(--ink-rule); }
.phero__in { padding-block: var(--s-5); }
.phero__back { display: inline-flex; align-items: center; gap: var(--s-1); min-height: 24px; margin-bottom: var(--s-4); font-size: var(--t-sm); color: var(--ink-link); }
.phero__eyebrow { color: var(--ink-fg-faint); }
.phero__title { margin: var(--s-3) 0 0; max-width: 30ch; font-family: var(--font-display); font-size: clamp(28px, 5vw, var(--t-3xl)); line-height: 1.08; color: var(--ink-fg-strong); text-wrap: balance; }
.phero__lead { margin: var(--s-3) 0 0; max-width: 72ch; font-size: var(--t-md); line-height: 1.55; color: var(--ink-fg-dim); }
.phero__meta { margin: var(--s-4) 0 0; font-family: var(--font-mono); font-size: var(--t-xs); color: var(--ink-fg-faint); }

/* El hueco debajo de la banda es igual al que separa los cuadros y, en un celular, al margen lateral. */
.trk { --gap: var(--s-4); display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--gap); padding-block: var(--gap) var(--s-8); }
.trk__side { display: grid; align-content: start; gap: var(--gap); min-width: 0; }
.trk__main { min-width: 0; margin-top: var(--s-3); }
.trk__h { margin: 0; font-family: var(--font-display); font-size: var(--t-xl); }
.trk__help { margin: var(--s-2) 0 var(--s-5); max-width: 72ch; font-size: var(--t-sm); color: var(--text-muted); }

.trk__auto { --collapse-inset: var(--s-4); background: var(--surface-sunken); border: 1px solid var(--rule); border-radius: var(--r-md); }
.trk__auto-title { display: flex; align-items: center; gap: var(--s-2); }
.trk__auto-text { margin: 0; max-width: 90ch; font-size: var(--t-sm); line-height: 1.55; }

@media (min-width: 960px) {
  .phero__in { padding-block: var(--s-6); }
  .trk { --gap: var(--s-5); }
  .trk__side { grid-template-columns: repeat(auto-fit, minmax(360px, 1fr)); align-content: stretch; }
}

.box { padding: var(--s-5); }
.box__h { margin: 0 0 var(--s-3); font-family: var(--font-display); font-size: var(--t-lg); }
.box__list { display: grid; gap: var(--s-2); margin: 0 0 var(--s-3); padding-left: var(--s-4); font-size: var(--t-sm); line-height: 1.6; }
/* Una caja sola ocupa todo el ancho: su lista se reparte en columnas. */
.box:only-child .box__list { grid-template-columns: repeat(auto-fit, minmax(min(100%, 18rem), 1fr)); column-gap: var(--s-6); }

.law { margin: 0; }
.law + .law { margin-top: var(--s-4); padding-top: var(--s-4); border-top: 1px solid var(--rule); }
.law__cite { font-family: var(--font-mono); font-size: var(--t-xs); color: var(--text-muted); }
.law blockquote { margin: var(--s-2) 0; font-size: var(--t-sm); line-height: 1.6; }
.law__note { margin: 0 0 var(--s-2); font-size: var(--t-sm); line-height: 1.55; color: var(--text-muted); }

.link { display: inline-flex; align-items: center; min-height: 24px; font-size: var(--t-sm); color: var(--celeste-deep); text-decoration: underline; text-underline-offset: 3px; }
</style>
