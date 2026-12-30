<script setup lang="ts">
import { changeLines, type CallChange } from '#shared/alerts/call-change'

definePageMeta({ middleware: 'auth' })

const { t, locale } = useI18n()
const localePath = useLocalePath()
const api = useMonitorApi()

useSeo({ title: t('inbox.title'), description: t('inbox.lead'), path: '/app/notificaciones', noindex: true })

interface InboxItem {
  id: string
  compraId: string
  matchedOn: { categories?: string[], keywords?: string[] } | null
  change: CallChange | null
  readAt: string | null
  createdAt: string
  call: {
    compraId: string
    subject: string
    buyer?: { name?: string }
    status: string
    tenderPeriod?: { endDate?: string }
    procurementMethodDetails?: string
    estimatedValue?: number
    currency?: string
  } | null
}

const items = ref<InboxItem[]>([])
// La campanita muestra el mismo número: marcar acá lo cambia allá.
const unread = useState('inbox-unread', () => 0)
const total = ref(0)
const hasMore = ref(false)
const loading = ref(false)
/** Qué acción falló, para decirlo al lado de su botón. */
const failed = ref<'more' | 'mark' | null>(null)
const marking = ref(false)
const PAGE = 20

async function load(reset = false) {
  loading.value = true
  try {
    const skip = reset ? 0 : items.value.length
    const res = await api.notifications.list({ limit: PAGE, skip })
    const batch = res.data.items as InboxItem[]
    items.value = reset ? batch : [...items.value, ...batch]
    unread.value = res.data.unread
    total.value = res.data.total
    hasMore.value = res.data.hasMore
  }
  finally {
    loading.value = false
  }
}

// Sólo en el navegador: el servidor pide sin la cookie, y la lista vive en refs que no viajan en el HTML.
const { status } = await useAsyncData('inbox-first', () => load(true).then(() => true), { server: false })

function fmtBudget(v?: number, currency?: string): string | null {
  if (v == null || !Number.isFinite(v)) return null
  return formatMoney(v, (currency ?? 'UYU').toUpperCase())
}

const closesIn = useDeadlineLabel()

function changes(item: InboxItem): string[] {
  return item.change ? changeLines(item.change, locale.value === 'en' ? 'en' : 'es') : []
}

function chips(item: InboxItem): string[] {
  const m = item.matchedOn
  if (!m) return []
  return [...(m.keywords ?? []), ...(m.categories ?? [])].slice(0, 5)
}

async function loadMore() {
  failed.value = null
  try {
    await load(false)
  }
  catch {
    failed.value = 'more'
  }
}

async function onOpen(item: InboxItem) {
  if (!item.readAt) {
    item.readAt = new Date().toISOString()
    unread.value = Math.max(0, unread.value - 1)
    api.notifications.read(item.id).catch(() => {})
  }
  await navigateTo(localePath(`/llamados/${item.compraId}`))
}

// La lista cambia cuando el servidor confirma. Antes cambiaba igual, y al recargar volvía todo sin leer.
async function markAll() {
  failed.value = null
  marking.value = true
  try {
    await api.notifications.readAll()
    unread.value = 0
    items.value = items.value.map(i => ({ ...i, readAt: i.readAt ?? new Date().toISOString() }))
  }
  catch {
    failed.value = 'mark'
  }
  finally {
    marking.value = false
  }
}
</script>

<template>
  <div class="u-container inbox">
    <header class="inbox__head">
      <div>
        <p class="u-eyebrow">
          {{ t('inbox.title') }}
        </p>
        <h1 class="u-hero">
          {{ t('inbox.title') }}
        </h1>
        <p class="inbox__lead">
          {{ t('inbox.lead') }}
        </p>
      </div>
      <v-btn
        v-if="unread > 0"
        variant="tonal"
        size="small"
        prepend-icon="mdi-check-all"
        :loading="marking"
        @click="markAll"
      >
        {{ t('inbox.markAllRead') }}
      </v-btn>
    </header>

    <p
      v-if="failed === 'mark'"
      class="inbox__error"
      role="alert"
    >
      {{ t('inbox.markFailed') }}
    </p>

    <p
      v-if="unread > 0"
      class="inbox__count"
    >
      {{ unread }} {{ t('inbox.newCount') }}
    </p>

    <LoadError v-if="status === 'error'" />

    <div
      v-else-if="!items.length && status === 'success'"
      class="panel inbox__empty"
    >
      <v-icon
        size="40"
        class="inbox__emptyicon"
      >
        mdi-bell-sleep-outline
      </v-icon>
      <p>{{ t('inbox.empty') }}</p>
      <v-btn
        variant="text"
        :to="localePath('/app/alertas')"
        prepend-icon="mdi-bell-plus-outline"
      >
        {{ t('alerts.new') }}
      </v-btn>
    </div>

    <ul
      v-else
      class="inbox__list"
    >
      <li
        v-for="item in items"
        :key="item.id"
      >
        <button
          class="inboxcard"
          :class="{ 'inboxcard--unread': !item.readAt }"
          type="button"
          @click="onOpen(item)"
        >
          <span
            class="inboxcard__dot"
            :class="{ 'inboxcard__dot--on': !item.readAt }"
          />
          <span class="inboxcard__body">
            <span class="inboxcard__title">{{ item.call?.subject || item.compraId }}</span>
            <span class="inboxcard__meta">
              <template v-if="item.call?.buyer?.name">{{ item.call.buyer.name }}</template>
              <template v-if="item.call?.procurementMethodDetails"> · {{ item.call.procurementMethodDetails }}</template>
            </span>
            <span
              v-for="line in changes(item)"
              :key="line"
              class="inboxcard__change"
            >
              {{ line }}
            </span>
            <span class="inboxcard__facts">
              <span
                v-if="fmtBudget(item.call?.estimatedValue, item.call?.currency)"
                class="inboxcard__budget"
              >
                {{ t('inbox.budget') }}: {{ fmtBudget(item.call?.estimatedValue, item.call?.currency) }}
              </span>
              <span
                v-if="closesIn(item.call?.tenderPeriod?.endDate)"
                class="inboxcard__closes"
              >
                ⏳ {{ closesIn(item.call?.tenderPeriod?.endDate) }}
              </span>
            </span>
            <span
              v-if="chips(item).length"
              class="inboxcard__chips"
            >
              <span class="inboxcard__why">{{ t('inbox.matched') }}:</span>
              <span
                v-for="c in chips(item)"
                :key="c"
                class="inboxcard__chip"
              >{{ c }}</span>
            </span>
          </span>
          <v-icon
            size="18"
            class="inboxcard__go"
          >
            mdi-chevron-right
          </v-icon>
        </button>
      </li>
    </ul>

    <div
      v-if="hasMore"
      class="inbox__more"
    >
      <v-btn
        variant="outlined"
        :loading="loading"
        @click="loadMore"
      >
        {{ t('inbox.loadMore') }}
      </v-btn>
      <p
        v-if="failed === 'more'"
        class="inbox__error"
        role="alert"
      >
        {{ t('inbox.moreFailed') }}
      </p>
    </div>
  </div>
</template>

<style scoped>
.inbox { padding-block: var(--s-6) var(--s-8); max-width: 760px; }
.inbox__head { display: flex; align-items: flex-start; justify-content: space-between; gap: var(--s-4); margin-bottom: var(--s-4); }
.inbox__lead { color: var(--text-muted); font-size: var(--t-sm); margin-top: var(--s-2); }
.inbox__error { color: var(--alerta); font-size: var(--t-sm); margin-block: var(--s-3); }
.inbox__count { color: var(--celeste-deep); font-size: var(--t-sm); font-weight: 600; margin-bottom: var(--s-3); }

.inbox__empty { display: flex; flex-direction: column; align-items: center; gap: var(--s-3); padding: var(--s-8) var(--s-4); text-align: center; color: var(--text-muted); }
.inbox__empty p { margin: 0; }
.inbox__emptyicon { opacity: 0.45; }

.inbox__list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--s-3); }

.inboxcard {
  display: flex;
  align-items: flex-start;
  gap: var(--s-3);
  width: 100%;
  padding: var(--s-4);
  border: 1px solid var(--rule);
  border-radius: var(--r-lg);
  background: var(--surface);
  text-align: left;
  cursor: pointer;
  transition: border-color var(--dur) var(--ease), background var(--dur) var(--ease);
}
.inboxcard:hover { border-color: var(--rule-strong); background: var(--surface-sunken); }
.inboxcard--unread { border-color: color-mix(in srgb, var(--celeste) 40%, var(--rule)); background: color-mix(in srgb, var(--celeste) 6%, transparent); }

.inboxcard__dot { flex: none; width: 9px; height: 9px; margin-top: 6px; border-radius: 50%; background: transparent; }
.inboxcard__dot--on { background: var(--celeste); }

.inboxcard__body { display: flex; flex-direction: column; gap: 4px; min-width: 0; flex: 1; }
.inboxcard__title { font-weight: 700; font-size: var(--t-base); line-height: 1.35; }
.inboxcard__meta { font-size: var(--t-sm); color: var(--text-muted); }
.inboxcard__change { font-size: var(--t-sm); font-weight: 600; }
.inboxcard__facts { display: flex; flex-wrap: wrap; gap: var(--s-2) var(--s-4); font-size: var(--t-sm); margin-top: 2px; }
.inboxcard__budget { font-weight: 600; font-family: var(--font-mono); }
.inboxcard__closes { color: var(--text-muted); }

.inboxcard__chips { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s-1) var(--s-2); margin-top: var(--s-1); }
.inboxcard__why { font-size: var(--t-xs); color: var(--text-muted); }
.inboxcard__chip {
  font-size: var(--t-xs);
  padding: 1px var(--s-2);
  border-radius: var(--r-full);
  background: var(--surface-sunken);
  color: var(--text-muted);
  border: 1px solid var(--rule);
}
.inboxcard__go { flex: none; color: var(--text-muted); margin-top: 2px; }

.inbox__more { display: flex; justify-content: center; margin-top: var(--s-5); }
</style>
