<script setup lang="ts">
import { organismLabel } from '#shared/organism-body'
import { callReference, callSubject } from '#shared/utils/call-subject'

interface CallItem { description?: string, classificationId?: string, classificationLabel?: string, quantity?: number, unit?: { name?: string } }
interface CallDoc { title?: string, url: string, format?: string }
interface OpenCall {
  compraId: string
  /** Falta en un llamado de otro sitio oficial. Ése trae `source`. */
  ocid?: string
  source?: string
  title: string
  description?: string
  buyer?: { id?: string, name?: string }
  procuringEntity?: { name?: string }
  procurementMethodDetails?: string
  status?: string
  publishDate?: string
  tenderPeriod?: { startDate?: string, endDate?: string }
  items?: CallItem[]
  documents?: CallDoc[]
  sourceUrl?: string | null
  savedByMe?: boolean
}

const { t } = useI18n()
const localePath = useLocalePath()
const route = useRoute()
const { user } = useAuth()
// Saving a call needs an account; hide the save control and its login hint when
// Firebase isn't configured. Viewing the call detail stays public.
const authEnabled = useAuthEnabled()
const api = useMonitorApi()
const { track } = useAnalytics()

const compraId = computed(() => String(route.params.compraId))

const { data, error } = await useFetch<{ data: OpenCall }>(() => `/api/open-calls/${compraId.value}`)
const call = computed<OpenCall>(() => data.value?.data ?? ({} as OpenCall))
// Un llamado con `source` no sale de Compras Estatales: el contacto nombra el sitio que lo publicó.
const publisherSite = computed(() => call.value.source && call.value.sourceUrl ? new URL(call.value.sourceUrl).host : undefined)

/**
 * WARNING: an unknown compraId must answer 404, not 200.
 *
 * This page used to render the generic "Llamados abiertos" title with an empty
 * body at HTTP 200 and `index, follow` for ANY id. `open_calls` churns and the
 * sitemap advertises 2,750 of them at `changefreq: daily`, so every expired call
 * became an indexable near-empty page — an unbounded soft-404 farm.
 *
 * A 5xx is NOT a miss. Following the pattern in `products/[code].vue`, only a
 * real 404 (or an OK answer carrying no call) counts as gone; a transient
 * failure must never noindex a live call.
 */
throwIfTransientFetchError(error.value)
const notFound = computed(() => fetchErrorStatus(error.value) === 404 || (!error.value && !data.value?.data))

if (import.meta.server && notFound.value) {
  setResponseStatus(useRequestEvent()!, 404)
}

// Guard against double-firing between SSR hydration and a later client nav.
let viewedId = ''
watch(compraId, (id) => {
  if (!id || id === viewedId) return
  viewedId = id
  track('view_item', { item_type: 'open_call', item_id: id })
}, { immediate: true })

const { data: benchData } = await useFetch<{ data: { benchmarks: Array<Record<string, unknown>> } }>(
  () => `/api/open-calls/${compraId.value}/benchmarks`,
)
const benchmarks = computed(() => benchData.value?.data?.benchmarks ?? [])

// "¿Cuánto ofertar para ganar?" — quantity × historical award unit price per line.
// (Bidder intel panel: estimate + benchmarks below.)
const { data: estimateData } = await useFetch<{ data: Record<string, unknown> }>(
  () => `/api/open-calls/${compraId.value}/estimate`,
)
const estimate = computed(() => estimateData.value?.data ?? null)

// "¿Quién ganó esto la última vez?" — named precedents per article. Lazy on
// purpose: it is one index walk per rubro and it sits below the fold, so it must
// not hold up the first paint of the call itself.
const { data: recentData } = await useLazyFetch<{ data: Record<string, unknown> }>(
  () => `/api/open-calls/${compraId.value}/recent-awards`,
)
const recentAwards = computed(() => recentData.value?.data ?? null)

const config = useRuntimeConfig()
const orgLd = useOrgLd()

const buyerName = call.value.buyer?.name || call.value.procuringEntity?.name
// El feed titula «Compra Directa 21586/2026». El objeto es lo que alguien busca y reconoce.
const heading = computed(() => callSubject(call.value) || t('llamados.title'))
const reference = computed(() => callReference(call.value) ?? call.value.procurementMethodDetails)
const seoTitle = callSubject(call.value, TITLE_MAX) || t('llamados.title')
/** «Cierra» o «Cerró»: la ficha de un llamado sigue en línea después del cierre. */
const closesKey = computed(() => isCallPast(call.value) ? 'llamados.closedOn' : 'llamados.closes')
const seoDescription = [
  callSubject(call.value, 90),
  [call.value.title, buyerName].filter(Boolean).join(', '),
  call.value.tenderPeriod?.endDate ? `${t(closesKey.value)} ${formatDate(call.value.tenderPeriod.endDate)}` : '',
].filter(Boolean).join('. ') || t('llamados.lead')

useSeo({
  title: notFound.value ? t('llamados.notFound.title') : seoTitle,
  description: notFound.value ? t('llamados.notFound.body') : seoDescription,
  path: `/llamados/${compraId.value}`,
  noindex: notFound.value,
  // No schema.org type honestly fits "open tender" (Event/GovernmentService would be a
  // forced match and risk a Search Console validation error) — a plain WebPage states the
  // facts without overclaiming a type.
  kicker: isCallPast(call.value) ? 'Llamado cerrado' : 'Llamado abierto',
  // Spanish source data in translated chrome: the name, the figures and the item
  // text are identical in /en, so the English twin is a near-duplicate answering
  // no English query. Indexed in es only. See useSeo's defaultLocaleOnly.
  defaultLocaleOnly: true,
  // A call that does not exist gets no graph: describing a missing thing is
  // exactly what makes a soft 404 look like a real page.
  ...(notFound.value
    ? {}
    : {
        jsonLd: [
          {
            '@context': 'https://schema.org',
            '@type': 'WebPage',
            'name': heading.value,
            'description': seoDescription,
            ...(buyerName ? { about: { '@type': 'Organization', 'name': buyerName } } : {}),
            ...(call.value.publishDate ? { datePublished: new Date(call.value.publishDate).toISOString() } : {}),
            'url': `${config.public.siteUrl}/llamados/${compraId.value}`,
          },
          {
            '@context': 'https://schema.org',
            ...orgLd,
          },
        ],
      }),
})

const status = computed(() => callStatus(call.value))

// --- Save / reminder (gated) ---
const saved = ref(false)
const reminderDays = ref<number>(0)
const savingState = ref(false)

onMounted(async () => {
  if (!user.value) return
  try {
    const res = await $fetch<{ data: OpenCall }>(`/api/open-calls/${compraId.value}`)
    saved.value = Boolean(res.data.savedByMe)
  }
  catch {
    saved.value = Boolean(call.value.savedByMe)
  }
})

async function toggleSave() {
  if (!user.value) return
  savingState.value = true
  try {
    if (saved.value) {
      await api.savedCalls.remove(compraId.value)
      saved.value = false
      reminderDays.value = 0
      track('call_unsave')
    }
    else {
      await api.savedCalls.save({ compraId: compraId.value })
      saved.value = true
      track('call_save')
    }
  }
  finally {
    savingState.value = false
  }
}

async function setReminder(days: number) {
  reminderDays.value = days
  if (!user.value) return
  await api.savedCalls.save({ compraId: compraId.value, reminderDaysBefore: days || undefined })
  saved.value = true
  track('call_reminder_set', { days })
}

/**
 * Where a document row links.
 *
 * The OCDS feed points every pliego/anexo at a raw `http` file (a
 * `pliego_*.pdf` served over plain http). From this https page the browser
 * blocks that as an insecure download, so the click silently does nothing.
 * Link instead to the official llamado page, which lists the same documents
 * and opens in the browser (`govDocumentUrl`); prefer the API-provided
 * `sourceUrl` when present.
 *
 * A call with `source` comes from another official site. Its files open over https.
 */
function docHref(d: { url?: string }): string {
  if (call.value.source && d.url) return d.url
  return call.value.sourceUrl ?? govDocumentUrl(d, call.value.ocid)
}
</script>

<template>
  <div class="u-container calldetail">
    <!-- An unknown or expired call answers 404 and says so, rather than
         rendering the generic index title over an empty body. -->
    <StatePanel
      v-if="notFound"
      :title="t('llamados.notFound.title')"
      :body="t('llamados.notFound.body')"
      :action-to="localePath('/llamados')"
      :action-label="t('llamados.notFound.action')"
      level="h1"
    />

    <template v-else>
      <NuxtLink
        :to="localePath('/llamados')"
        class="calldetail__back"
      >
        <v-icon size="16">
          mdi-arrow-left
        </v-icon> {{ t('nav.llamados') }}
      </NuxtLink>

      <header class="calldetail__head panel">
        <div class="calldetail__meta">
          <span
            class="tag"
            :class="status.tone"
          >{{ t(status.key) }}</span>
          <span
            v-if="reference"
            class="u-mono calldetail__method"
          >{{ reference }}</span>
        </div>
        <h1 class="calldetail__title">
          {{ heading }}
        </h1>
        <p
          v-if="call.buyer?.name"
          class="calldetail__buyer"
        >
          {{ organismLabel(call.buyer.id, call.buyer.name) }}{{ call.source && call.procuringEntity?.name ? ` · ${call.procuringEntity.name}` : '' }}
        </p>
        <div class="calldetail__facts">
          <span
            v-if="call.tenderPeriod?.endDate"
            class="calldetail__fact"
          >
            <v-icon size="16">mdi-calendar-clock</v-icon>
            {{ t(closesKey) }} <strong>{{ formatDateTime(call.tenderPeriod.endDate) }}</strong>
          </span>
          <span
            v-if="call.publishDate"
            class="calldetail__fact u-muted"
          >
            {{ t('llamados.published') }} {{ formatDate(call.publishDate) }}
          </span>
        </div>

        <div class="calldetail__actions">
          <a
            v-if="call.sourceUrl"
            :href="call.sourceUrl"
            target="_blank"
            rel="noopener"
            class="calldetail__source"
          >
            <v-icon size="16">mdi-open-in-new</v-icon> {{ t('llamados.source') }}
          </a>

          <template v-if="user">
            <v-btn
              :variant="saved ? 'flat' : 'outlined'"
              :color="saved ? 'success' : undefined"
              :loading="savingState"
              size="small"
              @click="toggleSave"
            >
              <v-icon
                start
                size="16"
              >
                {{ saved ? 'mdi-bookmark' : 'mdi-bookmark-outline' }}
              </v-icon>
              {{ saved ? t('llamados.saved') : t('llamados.save') }}
            </v-btn>
            <v-select
              v-if="saved"
              :model-value="reminderDays"
              :items="[{ title: '—', value: 0 }, { title: '3', value: 3 }, { title: '7', value: 7 }]"
              :label="t('llamados.remind')"
              density="compact"
              hide-details
              class="calldetail__remind"
              @update:model-value="setReminder"
            />
            <span
              v-if="saved"
              class="calldetail__follow"
            >{{ t('llamados.followNote') }}</span>
          </template>
          <NuxtLink
            v-else-if="authEnabled"
            :to="localePath('/login')"
            class="calldetail__loginhint u-muted"
          >
            {{ t('llamados.loginToSave') }}
          </NuxtLink>
        </div>
      </header>

      <div class="calldetail__grid">
        <div class="calldetail__main">
          <section
            v-if="call.description"
            class="panel calldetail__section"
          >
            <h2 class="u-eyebrow">
              {{ t('llamados.object') }}
            </h2>
            <p class="calldetail__desc">
              {{ call.description }}
            </p>
          </section>

          <section
            v-if="call.items?.length"
            class="panel calldetail__section"
          >
            <h2 class="u-eyebrow">
              {{ t('llamados.items') }}
            </h2>
            <ul class="calldetail__items">
              <li
                v-for="(it, i) in call.items"
                :key="`it-${i}`"
                class="calldetail__item"
              >
                <span class="calldetail__itemdesc">{{ it.description }}</span>
                <span
                  v-if="it.quantity"
                  class="u-mono u-muted"
                >{{ formatNumber(it.quantity) }} {{ it.unit?.name }}</span>
              </li>
            </ul>
          </section>

          <CallBidEstimate
            :estimate="(estimate as any)"
            :compra-id="compraId"
          />

          <CallRecentAwards :recent="(recentAwards as any)" />

          <PliegoSummary
            :compra-id="compraId"
            :has-benchmarks="benchmarks.length > 0"
          />

          <CallBenchmarks :benchmarks="(benchmarks as any)" />
        </div>

        <aside class="calldetail__aside u-follow">
          <CallContact
            :contact="(call as any).contact"
            :organism="call.buyer?.name"
            :site="publisherSite"
          />
          <section
            v-if="call.documents?.length"
            class="panel calldetail__section"
          >
            <h2 class="u-eyebrow">
              {{ t('llamados.documents') }}
            </h2>
            <ul class="calldetail__docs">
              <li
                v-for="(d, i) in call.documents"
                :key="`d-${i}`"
              >
                <a
                  :href="docHref(d)"
                  target="_blank"
                  rel="noopener"
                  class="calldetail__doc"
                >
                  <v-icon size="16">mdi-file-document-outline</v-icon>
                  <span class="u-truncate">{{ d.title || t('llamados.openDocument') }}</span>
                </a>
              </li>
            </ul>
          </section>
        </aside>
      </div>
    </template>
  </div>
</template>

<style scoped>
.calldetail { padding-block: var(--s-5) var(--s-8); }
.calldetail__back {
  display: inline-flex;
  align-items: center;
  gap: var(--s-1);
  color: var(--celeste-deep);
  text-decoration: none;
  font-size: var(--t-sm);
  margin-bottom: var(--s-4);
}
.calldetail__head { padding: var(--s-5); margin-bottom: var(--s-4); }
.calldetail__meta { display: flex; align-items: center; gap: var(--s-2); flex-wrap: wrap; margin-bottom: var(--s-3); }
.calldetail__method { font-size: var(--t-xs); color: var(--text-muted); }
.calldetail__title { font-family: var(--font-display); font-weight: 800; font-size: var(--t-2xl); line-height: 1.2; margin: 0 0 var(--s-2); }
.calldetail__buyer { font-size: var(--t-base); color: var(--text-muted); margin: 0 0 var(--s-3); }
.calldetail__facts { display: flex; flex-wrap: wrap; gap: var(--s-4); margin-bottom: var(--s-4); }
.calldetail__fact { display: inline-flex; align-items: center; gap: var(--s-1); font-size: var(--t-sm); }
.calldetail__actions { display: flex; align-items: center; gap: var(--s-3); flex-wrap: wrap; }
.calldetail__follow { flex-basis: 100%; color: var(--text-muted); font-size: var(--t-sm); }
.calldetail__source { display: inline-flex; align-items: center; gap: var(--s-1); color: var(--celeste-deep); text-decoration: none; font-size: var(--t-sm); }
.calldetail__source:hover { text-decoration: underline; }
.calldetail__remind { max-width: 120px; }
.calldetail__loginhint { font-size: var(--t-sm); text-decoration: none; }
.calldetail__grid { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--s-4); }
@media (min-width: 900px) { .calldetail__grid { grid-template-columns: minmax(0, 2fr) minmax(0, 1fr); } }
.calldetail__main, .calldetail__aside { display: flex; flex-direction: column; gap: var(--s-4); }
.calldetail__section { padding: var(--s-5); }
.calldetail__section h2 { margin: 0 0 var(--s-3); }
.calldetail__desc { line-height: 1.6; margin: 0; }
.calldetail__items { list-style: none; margin: 0; padding: 0; }
.calldetail__item { display: flex; justify-content: space-between; gap: var(--s-3); padding: var(--s-2) 0; border-bottom: 1px solid var(--rule); }
.calldetail__item:last-child { border-bottom: 0; }
.calldetail__docs { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--s-2); }
.calldetail__doc { display: flex; align-items: center; gap: var(--s-2); color: var(--celeste-deep); text-decoration: none; font-size: var(--t-sm); }
.calldetail__doc:hover { text-decoration: underline; }
</style>
