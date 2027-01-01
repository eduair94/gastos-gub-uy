<script setup lang="ts">
/** Los temas políticos que el sitio sigue, primero el que tuvo el último hecho. */
import type { Bilingual, TrackingEvent, TrackingStatus } from '#shared/types/tracking'

interface Row {
  slug: string
  origin: 'curado' | 'automatico'
  status: TrackingStatus
  title: Bilingual
  question: Bilingual
  summary: Bilingual
  lastEventAt: string
  lastEvent: TrackingEvent | null
  eventCount: number
  outletCount: number
}

const { t, locale } = useI18n()
const { counted } = useCounted()
const localePath = useLocalePath()
const route = useRoute()
const router = useRouter()

const lang = computed<'es' | 'en'>(() => (locale.value === 'en' ? 'en' : 'es'))
const page = computed(() => pageFromQuery(route.query.page))

const { data: res, error } = await useFetch<{ data: { items: Row[], pagination: { pages: number } } }>('/api/seguimientos', {
  query: computed(() => ({ page: page.value, limit: 20 })),
})
const items = computed(() => res.value?.data.items ?? [])
const totalPages = computed(() => res.value?.data.pagination.pages ?? 1)

const orgLd = useOrgLd()
useSeo(() => ({
  title: t('seo.trackings.title'),
  description: t('seo.trackings.description'),
  path: '/seguimientos',
  pages: res.value ? totalPages.value : null,
  kicker: t('trackings.eyebrow'),
  jsonLd: {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    'name': t('seo.trackings.title'),
    'description': t('seo.trackings.description'),
    'isPartOf': orgLd,
  },
}))
</script>

<template>
  <div class="trs">
    <section class="phero">
      <div class="phero__in u-container">
        <p class="u-eyebrow phero__eyebrow">
          {{ t('trackings.eyebrow') }}
        </p>
        <h1 class="phero__title">
          {{ t('trackings.title') }}
        </h1>
        <p class="phero__lead">
          {{ t('trackings.lead') }}
        </p>
      </div>
    </section>

    <div class="u-container trs__body">
      <LoadError v-if="isLoadFailure(error)" />
      <PaginatedList
        v-else
        :page="page"
        :total-pages="totalPages"
        @update:page="p => router.push({ query: p > 1 ? { page: String(p) } : {} })"
      >
        <div class="trs__grid">
          <v-card
            v-for="row in items"
            :key="row.slug"
            class="trow"
            border
            :to="localePath(`/seguimientos/${row.slug}`)"
          >
            <p class="trow__meta">
              {{ row.origin === 'automatico' ? t('trackings.autoShort') : row.title[lang] }}
              <template v-if="row.status === 'cerrado'">
                · {{ t('trackings.closed') }}
              </template>
            </p>
            <h2
              class="trow__q"
              :lang="row.origin === 'automatico' ? 'es' : undefined"
            >
              {{ row.question[lang] }}
            </h2>
            <p class="trow__sum">
              {{ row.summary[lang] }}
            </p>
            <p class="trow__foot">
              {{ t('trackings.lastEvent', { date: formatDate(row.lastEventAt) }) }} · {{ counted('events', row.eventCount) }} · {{ counted('outlets', row.outletCount) }}
            </p>
          </v-card>

          <v-card
            class="trow trow--how"
            border
          >
            <h2 class="trow__q">
              {{ t('trackings.howTitle') }}
            </h2>
            <p class="trow__sum">
              {{ t('trackings.howOpen') }}
            </p>
            <p class="trow__sum">
              {{ t('trackings.howPress') }}
            </p>
            <div class="trow__links">
              <NuxtLink :to="localePath('/parlamento')">
                {{ t('trackings.toParliament') }}
              </NuxtLink>
              <NuxtLink :to="localePath('/analytics/agenda')">
                {{ t('trackings.toAgenda') }}
              </NuxtLink>
              <a href="/docs">{{ t('trackings.toApi') }}</a>
            </div>
          </v-card>
        </div>
      </PaginatedList>
    </div>
  </div>
</template>

<style scoped>
.phero { background: var(--ink); color: var(--ink-fg); border-bottom: 1px solid var(--ink-rule); }
.phero__in { padding-block: var(--s-5); }
.phero__eyebrow { color: var(--ink-fg-faint); }
.phero__title { margin: var(--s-3) 0 0; font-family: var(--font-display); font-size: clamp(28px, 5vw, var(--t-3xl)); line-height: 1.08; color: var(--ink-fg-strong); text-wrap: balance; }
.phero__lead { margin: var(--s-3) 0 0; max-width: 68ch; line-height: 1.55; color: var(--ink-fg-dim); }

/* El hueco debajo de la banda es igual al que separa los cuadros y, en un celular, al margen lateral. */
.trs__body { --gap: var(--s-4); padding-block: var(--gap) var(--s-8); }
@media (min-width: 960px) {
  .phero__in { padding-block: var(--s-6); }
  .trs__body { --gap: var(--s-5); }
}
.trs__grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 26rem), 1fr)); gap: var(--gap); }

.trow { display: flex; flex-direction: column; gap: var(--s-3); padding: var(--s-5); }
.trow--how { background: var(--surface-sunken); }
.trow p, .trow h2 { margin: 0; }
.trow__meta, .trow__foot { font-family: var(--font-mono); font-size: var(--t-xs); color: var(--text-muted); }
.trow__q { font-family: var(--font-display); font-size: var(--t-lg); line-height: 1.25; text-wrap: balance; }
.trow__sum { font-size: var(--t-sm); line-height: 1.6; }
.trow .trow__foot { margin-top: auto; }
.trow__links { display: flex; flex-wrap: wrap; gap: var(--s-1) var(--s-4); margin-top: auto; }
.trow__links a { display: inline-flex; align-items: center; min-height: 24px; color: var(--celeste-deep); font-size: var(--t-sm); }
</style>
