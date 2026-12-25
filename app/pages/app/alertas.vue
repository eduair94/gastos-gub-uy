<script setup lang="ts">
import { significantWords } from '#shared/utils/text'

definePageMeta({ middleware: 'auth' })

const { t } = useI18n()
const { counted } = useCounted()
const api = useMonitorApi()
const route = useRoute()
const router = useRouter()
const { track } = useAnalytics()

useSeo({ title: t('alerts.title'), description: t('alerts.lead'), path: '/app/alertas', noindex: true })

interface Watch {
  _id: string
  name: string
  active?: boolean
  categories?: string[]
  keywords?: string[]
  keywordMode?: 'any' | 'all'
  lastMatchedAt?: string
}

const { data, refresh, status } = await useFetch<{ data: Watch[] }>('/api/watches', { server: false })
const watches = computed(() => data.value?.data ?? [])

const showForm = ref(false)
const editing = ref<Partial<Watch> | null>(null)

// Arriving from the /llamados "create an alert for this search" CTA (one keyword), or
// from a spending topic's "alert me about these calls" CTA (`keywords=` + `name=`, the
// topic's whole strong-term list). Either way the builder opens one save away.
onMounted(() => {
  if (route.query.new == null) return
  const kw = typeof route.query.keyword === 'string' ? route.query.keyword.trim() : ''
  const many = typeof route.query.keywords === 'string'
    ? route.query.keywords.split(',').map(k => k.trim()).filter(Boolean)
    : []
  const name = typeof route.query.name === 'string' ? route.query.name.trim() : ''

  if (many.length) editing.value = { name: name || many[0], keywords: many, keywordMode: 'any' }
  // La lista de llamados exige todas las palabras. La alerta que nace de ella también.
  else if (kw) editing.value = { name: kw, keywords: significantWords(kw), keywordMode: 'all' }
  else editing.value = null

  showForm.value = true
  track('alert_builder_open', { source: 'deeplink' })
  router.replace({ query: {} })
})

function newWatch() {
  editing.value = null
  showForm.value = true
  track('alert_builder_open', { source: 'button' })
}
function editWatch(w: Watch) {
  editing.value = w
  showForm.value = true
  track('alert_builder_open', { source: 'edit' })
}
async function onSaved() {
  showForm.value = false
  editing.value = null
  await refresh()
}
async function remove(w: Watch) {
  if (!window.confirm(t('alerts.deleteConfirm'))) return
  await api.watches.remove(w._id)
  track('alert_delete')
  await refresh()
}
</script>

<template>
  <div class="u-container alertas">
    <header class="alertas__head">
      <div>
        <p class="u-eyebrow">
          {{ t('alerts.title') }}
        </p>
        <h1 class="u-hero">
          {{ t('alerts.title') }}
        </h1>
        <p class="u-lead">
          {{ t('alerts.lead') }}
        </p>
      </div>
      <v-btn
        v-if="!showForm"
        color="primary"
        prepend-icon="mdi-plus"
        @click="newWatch"
      >
        {{ t('alerts.new') }}
      </v-btn>
    </header>

    <VerifyEmailNotice />

    <WatchForm
      v-if="showForm"
      :model-value="editing"
      class="alertas__form"
      @saved="onSaved"
      @cancel="showForm = false"
    />

    <div
      v-if="watches.length"
      class="alertas__list"
    >
      <article
        v-for="w in watches"
        :key="w._id"
        class="panel alertas__item"
      >
        <div class="alertas__itemhead">
          <h3 class="alertas__name">
            {{ w.name }}
          </h3>
          <span
            class="tag"
            :class="w.active ? 'tag--activo' : 'tag--neutral'"
          >
            {{ w.active ? t('alerts.activeChip') : t('alerts.pausedChip') }}
          </span>
        </div>
        <p
          v-if="w.keywords?.length"
          class="alertas__kw u-mono u-muted"
        >
          {{ w.keywords.join(' · ') }}
        </p>
        <p
          v-if="w.categories?.length"
          class="alertas__cat u-muted"
        >
          {{ counted('categories', w.categories.length) }}
        </p>
        <p
          v-if="w.lastMatchedAt"
          class="alertas__last u-muted"
        >
          {{ t('alerts.lastMatched', { date: formatDate(w.lastMatchedAt) }) }}
        </p>
        <div class="alertas__actions">
          <v-btn
            variant="text"
            size="small"
            prepend-icon="mdi-pencil"
            @click="editWatch(w)"
          >
            {{ t('alerts.edit') }}
          </v-btn>
          <v-btn
            variant="text"
            size="small"
            color="error"
            prepend-icon="mdi-delete-outline"
            @click="remove(w)"
          >
            {{ t('alerts.delete') }}
          </v-btn>
        </div>
      </article>
    </div>
    <div
      v-else-if="!showForm && status === 'success'"
      class="panel alertas__empty"
    >
      {{ t('alerts.empty') }}
    </div>
  </div>
</template>

<style scoped>
.alertas { padding-block: var(--s-6) var(--s-8); }
.alertas__head { display: flex; align-items: flex-start; justify-content: space-between; gap: var(--s-4); flex-wrap: wrap; margin-bottom: var(--s-5); }
.alertas__form { margin-bottom: var(--s-5); }
.alertas__list { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: var(--s-3); }
.alertas__item { padding: var(--s-4); display: flex; flex-direction: column; gap: var(--s-2); }
.alertas__itemhead { display: flex; align-items: center; justify-content: space-between; gap: var(--s-2); }
.alertas__name { font-family: var(--font-display); font-weight: 700; font-size: var(--t-base); margin: 0; }
.alertas__kw, .alertas__cat, .alertas__last { margin: 0; font-size: var(--t-xs); }
.alertas__actions { display: flex; gap: var(--s-1); margin-top: var(--s-1); }
.alertas__empty { padding: var(--s-6); text-align: center; color: var(--text-muted); }
</style>
