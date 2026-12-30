<script setup lang="ts">
const { t } = useI18n()
const { counted } = useCounted()
const localePath = useLocalePath()
const route = useRoute()
const router = useRouter()
// Browsing open calls is public (backed by the DB); the "create alert" CTA needs
// accounts, so it's hidden when Firebase isn't configured.
const authEnabled = useAuthEnabled()
const { track } = useAnalytics()

const PAGE_SIZE = 24
const DEFAULT_SORT = 'deadline'

const q = ref(typeof route.query.q === 'string' ? route.query.q : '')
const sort = ref(typeof route.query.sort === 'string' ? route.query.sort : DEFAULT_SORT)
const page = ref(pageFromQuery(route.query.page))
/** `?buyer=<id>` llega desde la ficha del organismo. */
const buyer = ref(typeof route.query.buyer === 'string' ? route.query.buyer : '')
// Off by default: the list hides calls whose reception deadline already passed
// (a still-'open' status lags the sync). Toggle on to also see expired ones.
const includeExpired = ref(route.query.includeExpired === '1')

const query = computed(() => ({
  q: q.value || undefined,
  buyer: buyer.value || undefined,
  sort: sort.value,
  page: page.value,
  limit: PAGE_SIZE,
  includeExpired: includeExpired.value ? '1' : undefined,
}))

const { data, pending, error } = await useFetch<{ data: { calls: Array<Record<string, unknown> & { buyer?: { name?: string } }>, pagination: { total: number | null, hasMore: boolean } } }>(
  '/api/open-calls',
  { query },
)

const calls = computed(() => data.value?.data?.calls ?? [])
const pagination = computed(() => data.value?.data?.pagination)
/** Sin total queda una página más mientras la API diga que hay. */
const totalPages = computed(() => {
  const p = pagination.value
  if (!p) return page.value
  return p.total != null ? Math.max(1, Math.ceil(p.total / PAGE_SIZE)) : page.value + (p.hasMore ? 1 : 0)
})
/** Una búsqueda, un organismo o los vencidos: la vista repite llamados que la lista limpia ya tiene. */
const isFiltered = computed(() => Boolean(q.value || buyer.value || includeExpired.value || sort.value !== DEFAULT_SORT))

/** El nombre sale de los llamados. Sin resultados queda el código. */
const buyerName = computed(() => calls.value[0]?.buyer?.name ?? buyer.value)

function clearBuyer() {
  buyer.value = ''
  page.value = 1
  track('filter_clear', { surface: 'llamados' })
}

watch([q, sort, page, includeExpired, buyer], () => {
  router.replace({ query: {
    q: q.value || undefined,
    buyer: buyer.value || undefined,
    sort: sort.value === DEFAULT_SORT ? undefined : sort.value,
    page: page.value > 1 ? page.value : undefined,
    includeExpired: includeExpired.value ? '1' : undefined,
  } })
})
// Otra lista empieza en su primera página: la 5 de antes puede no existir.
watch([q, sort, includeExpired, buyer], () => {
  page.value = 1
})
watch(includeExpired, (v) => {
  track('filter_change', { surface: 'llamados', filter: 'includeExpired', value: v })
})

function submitSearch() {
  page.value = 1
  if (q.value.trim()) track('search', { search_term: q.value.trim(), location: 'llamados' })
  else track('filter_clear', { surface: 'llamados' })
}

watch(sort, s => track('sort_change', { surface: 'llamados', sort: s }))

// The CTA promises "an alert for THIS search", so carry the current keyword into the
// alert builder (`?new=1` auto-opens the form, `?keyword=` prefills it). Guests are
// bounced to /login by the auth middleware and returned here with the keyword intact.
const createAlertTo = computed(() => ({
  path: localePath('/app/alertas'),
  query: { new: '1', ...(q.value.trim() ? { keyword: q.value.trim() } : {}) },
}))

const siteUrl = useRuntimeConfig().public.siteUrl as string
const orgLd = useOrgLd()

useSeo(() => ({
  title: t('llamados.title'),
  description: t('llamados.lead'),
  path: '/llamados',
  pages: pagination.value ? totalPages.value : null,
  noindex: isFiltered.value,
  kicker: 'Llamados',
  jsonLd: [
    {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      'name': t('llamados.title'),
      'description': t('llamados.lead'),
    },
    {
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      // Mirrors what's actually on screen right now (current page/search/sort),
      // capped well below the fetch's limit=24 to keep the node small.
      'itemListElement': calls.value.slice(0, 20).map((c, i) => ({
        '@type': 'ListItem',
        'position': (page.value - 1) * PAGE_SIZE + i + 1,
        'name': (c.subject || c.title) as string,
        'url': `${siteUrl}/llamados/${c.compraId as string}`,
      })),
    },
    orgLd,
  ],
}))
</script>

<template>
  <div class="u-container llamados">
    <header class="llamados__head">
      <p class="u-eyebrow">
        {{ t('nav.llamados') }}
      </p>
      <h1 class="u-hero">
        {{ t('llamados.title') }}
      </h1>
      <p class="u-lead">
        {{ t('llamados.lead') }}
      </p>
    </header>

    <div class="llamados__toolbar">
      <form
        class="llamados__search"
        role="search"
        data-tour="llamados-search"
        @submit.prevent="submitSearch"
      >
        <v-text-field
          v-model="q"
          :placeholder="t('llamados.searchPlaceholder')"
          :aria-label="t('llamados.searchPlaceholder')"
          prepend-inner-icon="mdi-magnify"
          hide-details
          density="comfortable"
          clearable
          @click:clear="submitSearch"
        />
      </form>
      <v-select
        v-model="sort"
        :items="[{ title: t('llamados.sortDeadline'), value: 'deadline' }, { title: t('llamados.sortNewest'), value: 'newest' }]"
        :label="t('llamados.sortBy')"
        hide-details
        density="comfortable"
        class="llamados__sort"
      />
      <v-checkbox
        v-model="includeExpired"
        :label="t('llamados.showExpired')"
        hide-details
        density="comfortable"
        class="llamados__expired"
      />
      <NuxtLink
        v-if="authEnabled"
        :to="createAlertTo"
        class="llamados__cta"
        data-tour="llamados-cta"
      >
        <v-icon size="18">
          mdi-bell-plus-outline
        </v-icon>
        {{ t('llamados.createAlertCta') }}
      </NuxtLink>
    </div>

    <p
      v-if="buyer"
      class="llamados__buyer"
    >
      <span>{{ t('llamados.filterBuyer') }}: <strong>{{ buyerName }}</strong></span>
      <button
        type="button"
        class="llamados__clear"
        @click="clearBuyer"
      >
        {{ t('llamados.clearBuyer') }}
      </button>
    </p>

    <AudienceHook variant="band" />

    <p
      v-if="pagination?.total != null"
      class="llamados__count u-mono u-muted"
    >
      {{ counted('calls', pagination.total) }}
    </p>

    <PaginatedList
      v-model:page="page"
      :total-pages="totalPages"
      :nofollow="isFiltered"
    >
      <LoadError v-if="error" />
      <div
        v-else-if="pending"
        class="llamados__grid"
      >
        <div
          v-for="i in 6"
          :key="i"
          class="occard panel llamados__skel"
        />
      </div>
      <div
        v-else-if="calls.length"
        class="llamados__grid"
        data-tour="llamados-grid"
      >
        <OpenCallCard
          v-for="c in calls"
          :key="(c.compraId as string)"
          :call="(c as any)"
        />
      </div>
      <div
        v-else
        class="llamados__empty panel"
      >
        {{ t('llamados.empty') }}
      </div>
    </PaginatedList>

    <p class="llamados__services">
      {{ t('llamados.servicesLead') }}
      <NuxtLink :to="localePath('/comparativa')">
        {{ t('llamados.servicesLink') }}
      </NuxtLink>
    </p>
    <p class="llamados__services">
      {{ t('llamados.guidesLead') }}
      <NuxtLink :to="localePath('/guias/compras-estatales')">
        {{ t('nav.guiaCompras') }}
      </NuxtLink>
      ·
      <NuxtLink :to="localePath('/guias/rupe')">
        {{ t('nav.guiaRupe') }}
      </NuxtLink>
      ·
      <NuxtLink :to="localePath('/convenios-marco')">
        {{ t('nav.conveniosMarco') }}
      </NuxtLink>
    </p>
  </div>
</template>

<style scoped>
.llamados { padding-block: var(--s-6) var(--s-8); }
.llamados__head { margin-bottom: var(--s-5); }
.llamados__toolbar {
  display: flex;
  gap: var(--s-3);
  align-items: center;
  flex-wrap: wrap;
  margin-bottom: var(--s-4);
}
.llamados__search { flex: 1 1 280px; }
.llamados__sort { max-width: 200px; }
.llamados__cta {
  display: inline-flex;
  align-items: center;
  gap: var(--s-2);
  padding: 0 var(--s-4);
  height: 44px;
  border-radius: var(--r-md);
  background: var(--cta-fill);
  color: var(--cta-fg);
  font-weight: 600;
  font-size: var(--t-sm);
  text-decoration: none;
  white-space: nowrap;
}
.llamados__cta:hover { filter: brightness(1.05); }
.llamados__buyer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s-2) var(--s-3);
  margin: 0 0 var(--s-4);
  font-size: var(--t-sm);
}
.llamados__clear {
  min-height: 24px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--celeste-deep);
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}
.llamados__clear:hover { text-decoration: underline; }
.llamados__count { margin: 0 0 var(--s-3); }
.llamados__grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: var(--s-3);
}
.llamados__services { margin: var(--s-5) 0 0; font-size: var(--t-sm); color: var(--text-muted); }
.llamados__services a { color: var(--celeste-deep); font-weight: 600; }
.llamados__skel { min-height: 150px; opacity: 0.5; }
.llamados__empty { padding: var(--s-6); text-align: center; color: var(--text-muted); }

/* Letra al doble en el navegador, o un teléfono de menos de 352 px (DESIGN.md, «Large text»). */
@media (max-width: 22rem) {
  .llamados__cta { height: auto; min-height: 44px; white-space: normal; }
}
</style>
