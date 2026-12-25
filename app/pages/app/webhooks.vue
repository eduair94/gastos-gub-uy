<script setup lang="ts">
import { filtersForEvents, WEBHOOK_EVENTS } from '#shared/webhooks/filters'
import type { IWebhookFilters, WebhookEvent } from '#shared/types/monitor'
import { splitKeywords } from '#shared/utils/text'

definePageMeta({ middleware: 'auth' })

const { t } = useI18n()
const api = useMonitorApi()
const { track } = useAnalytics()

useSeo({ title: t('webhooks.title'), description: t('webhooks.lead'), path: '/app/webhooks', noindex: true })

interface Hook {
  _id: string
  url: string
  events: string[]
  active: boolean
  failureCount: number
  lastDeliveryAt: string | null
  createdAt: string
}

const { data, refresh, status } = await useFetch<{ data: Hook[] }>('/api/v1/webhooks', { server: false })
const hooks = computed(() => data.value?.data ?? [])

function eventLabel(e: string): string {
  if (e === 'tender.matched') return t('webhooks.eventTenderMatched')
  if (e === 'anomaly.detected') return t('webhooks.eventAnomalyDetected')
  if (e === 'award.created') return t('webhooks.eventAwardCreated')
  return e
}

// ---- Create dialog ----
const createOpen = ref(false)
const form = reactive({
  url: '',
  events: [] as WebhookEvent[],
  minAmount: null as number | null,
  categories: '',
  keywords: '',
  supplierId: '',
})
const creating = ref(false)
const createError = ref('')

function openCreate() {
  form.url = ''
  form.events = []
  form.minAmount = null
  form.categories = ''
  form.keywords = ''
  form.supplierId = ''
  createError.value = ''
  createOpen.value = true
}

// Un filtro que algún evento elegido no entiende se esconde: el servidor lo rechaza.
const usable = computed(() => filtersForEvents(form.events))
const amountHint = computed(() => {
  if (form.events.includes('tender.matched')) return t('webhooks.minAmountTender')
  if (form.events.includes('anomaly.detected')) return t('webhooks.minAmountAnomaly')
  return ''
})

function readFilters(): IWebhookFilters {
  const all: IWebhookFilters = {
    // Un código no es una palabra: `SC2.6.5.3` se compara letra por letra y `28267,28268` son dos.
    categories: form.categories.split(/[,;\s]+/).filter(Boolean).map(code => code.toUpperCase()),
    keywords: splitKeywords([form.keywords]),
    supplierId: form.supplierId.trim() || undefined,
    minAmount: form.minAmount ?? undefined,
  }
  return Object.fromEntries(usable.value.filter(name => name in all).map(name => [name, all[name]]))
}

// ---- One-time secret reveal ----
const revealOpen = ref(false)
const newSecret = ref('')

async function submitCreate() {
  if (form.events.length === 0) {
    createError.value = t('webhooks.needEvent')
    return
  }
  creating.value = true
  createError.value = ''
  try {
    const res = await api.webhooks.create({
      url: form.url.trim(),
      events: form.events,
      filters: readFilters(),
    })
    newSecret.value = res.data.secret
    track('webhook_create', { events: form.events.join(',') })
    createOpen.value = false
    revealOpen.value = true
    await refresh()
  }
  catch (e) {
    createError.value = serverReason(e) || t('webhooks.createError')
  }
  finally {
    creating.value = false
  }
}

// ---- Test + delete ----
const testResult = reactive<Record<string, string>>({})
async function testHook(row: Hook) {
  testResult[row._id] = '…'
  try {
    const res = await api.webhooks.test(row._id)
    testResult[row._id] = res.data.ok
      ? `${t('webhooks.testOk')}${res.data.status ? ` (${res.data.status})` : ''}`
      : t('webhooks.testFail')
    // The endpoint's own HTTP status is the whole point of a test — it tells us
    // whether integrators are failing on 404s, 401s or timeouts.
    track('webhook_test', { ok: !!res.data.ok, status: res.data.status ?? 0 })
    if (res.data.ok && !row.active) await refresh()
  }
  catch {
    testResult[row._id] = t('webhooks.testFail')
    track('webhook_test', { ok: false, status: 0 })
  }
}

const actionError = ref('')
async function remove(row: Hook) {
  if (!window.confirm(t('webhooks.removeConfirm'))) return
  actionError.value = ''
  try {
    await api.webhooks.remove(row._id)
    track('webhook_delete')
  }
  catch (e) {
    actionError.value = serverReason(e) || t('auth.genericError')
  }
  await refresh()
}

function fmtDate(iso: string | null): string {
  return formatDate(iso)
}
</script>

<template>
  <div class="u-container wh">
    <header class="wh__head">
      <p class="u-eyebrow">
        {{ t('webhooks.title') }}
      </p>
      <h1 class="u-hero">
        {{ t('webhooks.title') }}
      </h1>
      <p class="wh__lead">
        {{ t('webhooks.lead') }}
      </p>
    </header>

    <section class="panel wh__section">
      <p class="wh__intro">
        {{ t('webhooks.intro') }}
      </p>
      <!-- /docs is same-origin, so the global outbound-link delegate ignores it;
           this is the only signal that anyone reached the API reference. -->
      <a
        href="/docs"
        target="_blank"
        rel="noopener"
        class="wh__doclink"
        @click="track('docs_open', { source: 'webhooks' })"
      >
        <v-icon size="16">
          mdi-book-open-variant
        </v-icon>
        {{ t('webhooks.docsLink') }}
      </a>
    </section>

    <div class="wh__toolbar">
      <v-btn
        color="primary"
        prepend-icon="mdi-plus"
        @click="openCreate"
      >
        {{ t('webhooks.create') }}
      </v-btn>
    </div>

    <p
      v-if="actionError"
      class="wh__err"
      role="alert"
    >
      {{ actionError }}
    </p>

    <section class="panel wh__section">
      <div
        v-if="status === 'pending' || status === 'idle'"
        class="wh__empty"
      >
        <v-progress-circular
          indeterminate
          size="24"
        />
      </div>
      <p
        v-else-if="status === 'error'"
        class="wh__empty"
      >
        {{ t('errors.generic.body') }}
      </p>
      <p
        v-else-if="hooks.length === 0"
        class="wh__empty"
      >
        {{ t('webhooks.empty') }}
      </p>
      <v-table
        v-else
        density="comfortable"
      >
        <thead>
          <tr>
            <th>{{ t('webhooks.colUrl') }}</th>
            <th>{{ t('webhooks.colEvents') }}</th>
            <th>{{ t('webhooks.colStatus') }}</th>
            <th>{{ t('webhooks.colCreated') }}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="row in hooks"
            :key="row._id"
          >
            <td class="u-mono wh__url">
              {{ row.url }}
            </td>
            <td>
              <v-chip
                v-for="e in row.events"
                :key="e"
                size="x-small"
                class="mr-1"
                label
              >
                {{ eventLabel(e) }}
              </v-chip>
            </td>
            <td>
              <v-chip
                size="x-small"
                :color="row.active ? 'success' : 'error'"
                label
              >
                {{ row.active ? t('webhooks.active') : t('webhooks.disabledState') }}
              </v-chip>
              <p
                v-if="!row.active"
                class="wh__hint"
              >
                {{ t('webhooks.disabledHint') }}
              </p>
            </td>
            <td>{{ fmtDate(row.createdAt) }}</td>
            <td class="wh__actions">
              <v-btn
                variant="text"
                size="small"
                @click="testHook(row)"
              >
                {{ t('webhooks.test') }}
              </v-btn>
              <span
                v-if="testResult[row._id]"
                class="wh__testres"
              >{{ testResult[row._id] }}</span>
              <v-btn
                variant="text"
                size="small"
                color="error"
                @click="remove(row)"
              >
                {{ t('webhooks.remove') }}
              </v-btn>
            </td>
          </tr>
        </tbody>
      </v-table>
    </section>

    <!-- Create dialog -->
    <SiteDialog
      v-model="createOpen"
      :label="t('webhooks.createTitle')"
      max-width="480"
    >
      <v-card>
        <v-card-title>{{ t('webhooks.createTitle') }}</v-card-title>
        <v-card-text>
          <v-text-field
            v-model="form.url"
            :label="t('webhooks.urlField')"
            :hint="t('webhooks.urlHint')"
            persistent-hint
            placeholder="https://"
            autofocus
          />
          <p class="wh__grouplabel">
            {{ t('webhooks.events') }}
          </p>
          <v-checkbox
            v-for="ek in WEBHOOK_EVENTS"
            :key="ek"
            v-model="form.events"
            :value="ek"
            :label="eventLabel(ek)"
            hide-details
            density="compact"
          />
          <template v-if="form.events.length">
            <p class="wh__grouplabel">
              {{ t('webhooks.filtersOptional') }}
            </p>
            <v-text-field
              v-if="usable.includes('keywords')"
              v-model="form.keywords"
              :label="t('webhooks.keywords')"
              hide-details
              density="compact"
              class="mb-2"
            />
            <v-text-field
              v-if="usable.includes('categories')"
              v-model="form.categories"
              :label="t('webhooks.categories')"
              hide-details
              density="compact"
              class="mb-2"
            />
            <v-text-field
              v-if="usable.includes('supplierId')"
              v-model="form.supplierId"
              :label="t('webhooks.supplierId')"
              hide-details
              density="compact"
              class="mb-2"
            />
            <AmountField
              v-model="form.minAmount"
              :label="t('webhooks.minAmount')"
              density="compact"
            />
            <p
              v-if="amountHint"
              class="wh__hint"
            >
              {{ amountHint }}
            </p>
          </template>
          <p
            v-if="createError"
            class="wh__err"
          >
            {{ createError }}
          </p>
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn
            variant="text"
            @click="createOpen = false"
          >
            {{ t('webhooks.cancel') }}
          </v-btn>
          <v-btn
            color="primary"
            :loading="creating"
            :disabled="!form.url.trim()"
            @click="submitCreate"
          >
            {{ t('webhooks.confirmCreate') }}
          </v-btn>
        </v-card-actions>
      </v-card>
    </SiteDialog>

    <OneTimeSecret
      v-model="revealOpen"
      :value="newSecret"
      :title="t('webhooks.createdTitle')"
      :warning="t('webhooks.createdWarning')"
      @copied="track('webhook_secret_copy')"
    />
  </div>
</template>

<style scoped>
.wh { padding-block: var(--s-6) var(--s-8); max-width: 920px; }
.wh__head { margin-bottom: var(--s-5); }
.wh__lead { color: var(--text-muted); margin-top: var(--s-2); }
.wh__section { padding: var(--s-5); margin-bottom: var(--s-4); }
.wh__intro { margin: 0 0 var(--s-3); color: var(--text); }
.wh__doclink { display: inline-flex; align-items: center; gap: var(--s-2); color: var(--celeste-deep); text-decoration: none; font-size: var(--t-sm); }
.wh__doclink:hover { text-decoration: underline; }
.wh__toolbar { display: flex; justify-content: flex-end; margin-bottom: var(--s-3); }
.wh__empty { text-align: center; color: var(--text-muted); padding: var(--s-5); }
.wh__url { max-width: 260px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wh__actions { display: flex; align-items: center; gap: var(--s-1); flex-wrap: wrap; }
.wh__testres { font-size: var(--t-xs); color: var(--text-muted); }
.wh__grouplabel { margin: var(--s-4) 0 var(--s-1); font-size: var(--t-sm); color: var(--text-muted); }
/* --rojo is not a token in this system; it fell back to a hex that ignores the
   theme, so error text stayed dark red on the dark surface. --alerta is the signal. */
.wh__hint { margin: var(--s-1) 0 0; font-size: var(--t-xs); color: var(--text-muted); }
.wh__err { color: var(--alerta); font-size: var(--t-sm); margin-top: var(--s-2); }
.mr-1 { margin-right: 4px; }
.mb-2 { margin-bottom: var(--s-2); }
</style>
