<script setup lang="ts">
/**
 * Los convenios marco vigentes, cuándo vence cada uno y el aviso para quien vende.
 *
 * Los datos los escribe `src/jobs/refresh-framework-agreements.ts` una vez por día desde la ficha
 * oficial de cada adjudicación. El correo del aviso sale del mismo job.
 */
import type { DataColumn } from '~/components/DataTable.vue'
import { daysOfValidity, EXPIRY_STAGES } from '#shared/framework-agreements'

interface Agreement {
  compraId: string
  number: string
  buyer: string
  object: string
  validUntil: string
  daysLeft: number
  extensions: { publishedAt: string, url: string }[]
  participants: number
  storeUrl?: string
  sourceUrl: string
}
interface Call { compraId: string, title: string, buyer: string | null, endDate: string | null }

const { t } = useI18n()
const localePath = useLocalePath()
const { user } = useAuth()
const authEnabled = useAuthEnabled()
const { track } = useAnalytics()

const { data: res, error } = await useFetch<{ data: { checkedAt: string, agreements: Agreement[], calls: Call[] } }>('/api/convenios-marco')
// Los días se cuentan acá: la respuesta de la API puede venir de la caché de ayer.
const agreements = computed(() => (res.value?.data.agreements ?? []).map(a => ({ ...a, daysLeft: daysOfValidity(a.validUntil) })))
const inForce = computed(() => agreements.value.filter(a => a.daysLeft >= 0))
const expired = computed(() => agreements.value.filter(a => a.daysLeft < 0).reverse())
const calls = computed(() => res.value?.data.calls ?? [])

const loginTo = computed(() => ({ path: localePath('/login'), query: { redirect: localePath('/convenios-marco') } }))

const expiredColumns = computed<DataColumn<Agreement>[]>(() => [
  { key: 'object', label: t('conveniosMarco.col.object'), primary: true },
  { key: 'validUntil', label: t('conveniosMarco.col.validUntil'), width: '11rem' },
  { key: 'extensions', label: t('conveniosMarco.col.extensions'), width: '10rem' },
  { key: 'participants', label: t('conveniosMarco.col.participants'), align: 'end', mono: true, width: '7rem' },
])
/** Sin cuentas no hay a quién avisar. */
const columns = computed<DataColumn<Agreement>[]>(() => (authEnabled
  ? [...expiredColumns.value, { key: 'follow', label: t('conveniosMarco.col.follow'), align: 'end', width: '10rem' }]
  : expiredColumns.value))

function timeLeft(days: number): string {
  if (days === 0) return t('conveniosMarco.today')
  return days < 60 ? t('conveniosMarco.days', { n: days }, days) : t('conveniosMarco.months', { n: Math.floor(days / 30.4) })
}

// --- El aviso ---
const followed = ref<string[]>([])
const emailOn = ref(true)
const saving = ref<string | null>(null)
const followFailed = ref(false)
watch(user, async (now) => {
  if (!now || !import.meta.client) return
  const mine = await $fetch<{ data: { compraIds: string[], emailOn: boolean } }>('/api/convenios-marco/follows').catch(() => null)
  if (!mine) return
  followed.value = mine.data.compraIds
  emailOn.value = mine.data.emailOn
}, { immediate: true })

async function toggleFollow(compraId: string) {
  const follows = followed.value.includes(compraId)
  saving.value = compraId
  followFailed.value = false
  try {
    if (follows) await $fetch(`/api/convenios-marco/follows/${compraId}`, { method: 'DELETE' })
    else await $fetch('/api/convenios-marco/follows', { method: 'POST', body: { compraId } })
    followed.value = follows ? followed.value.filter(id => id !== compraId) : [...followed.value, compraId]
    if (!follows) track('agreement_follow')
  }
  catch {
    followFailed.value = true
  }
  finally {
    saving.value = null
  }
}

const faq = computed(() => ['what', 'length', 'join', 'buy'].map(key => ({
  key, q: t(`conveniosMarco.faq.${key}.q`), a: t(`conveniosMarco.faq.${key}.a`),
})))
const sources = computed(() => [
  { outlet: 'Compras Estatales', title: t('conveniosMarco.sources.list'), url: 'https://www.comprasestatales.gub.uy/consultas/buscar/tipo-pub/ADJ/tipo-compra/CM/tipo-doc/R/filtro-cat/CAT/orden/ORD_MOD/tipo-orden/DESC' },
  { outlet: 'ARCE', title: t('conveniosMarco.sources.manual'), url: 'https://www.comprasestatales.gub.uy/ManualesDeUsuarios/manual-procedimiento-compras/Conveniosmarco.html' },
  { outlet: 'ARCE', title: t('conveniosMarco.sources.procedure'), url: 'https://www.comprasestatales.gub.uy/ManualesDeUsuarios/manual-procedimiento-compras/Procedimientodesuscripciondeconv.html' },
])

const breadcrumbLd = useBreadcrumbLd([{ name: t('nav.home'), path: '/' }, { name: t('nav.conveniosMarco') }])
useSeo(() => ({
  title: t('seo.conveniosMarco.title'),
  description: t('seo.conveniosMarco.description'),
  path: '/convenios-marco',
  kicker: t('nav.conveniosMarco'),
  jsonLd: [
    breadcrumbLd,
    {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      'mainEntity': faq.value.map(f => ({ '@type': 'Question', 'name': f.q, 'acceptedAnswer': { '@type': 'Answer', 'text': f.a } })),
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
        <h1 class="hero__title">
          {{ t('conveniosMarco.title') }}
        </h1>
        <p class="hero__dek">
          {{ t('conveniosMarco.lead') }}
        </p>
      </div>
    </v-sheet>

    <div class="u-container page">
      <LoadError v-if="error" />

      <section
        v-if="calls.length"
        class="block"
      >
        <h2 class="block__h">
          {{ t('conveniosMarco.callsTitle') }}
        </h2>
        <ul class="calls">
          <li
            v-for="c in calls"
            :key="c.compraId"
          >
            <NuxtLink :to="localePath(`/llamados/${c.compraId}`)">
              {{ c.title }}
            </NuxtLink>
            <span class="u-muted">{{ t('conveniosMarco.callCloses', { date: formatDate(c.endDate) }) }}</span>
          </li>
        </ul>
      </section>

      <section
        v-if="inForce.length"
        class="block"
      >
        <h2 class="block__h">
          {{ t('conveniosMarco.inForceTitle', { n: inForce.length }) }}
        </h2>
        <p
          v-if="authEnabled"
          class="block__note"
        >
          {{ t('conveniosMarco.followNote', { first: EXPIRY_STAGES[0], second: EXPIRY_STAGES[1] }) }}
          <NuxtLink
            v-if="!user"
            :to="loginTo"
          >{{ t('conveniosMarco.login') }}</NuxtLink>
        </p>
        <VerifyEmailNotice class="mb-3" />
        <v-alert
          v-if="user && !emailOn"
          type="warning"
          variant="tonal"
          density="compact"
          class="mb-3"
        >
          {{ t('conveniosMarco.emailOff') }}
          <NuxtLink :to="localePath('/app/cuenta')">
            {{ t('conveniosMarco.emailOffLink') }}
          </NuxtLink>
        </v-alert>
        <v-alert
          v-if="followFailed"
          type="error"
          variant="tonal"
          density="compact"
          class="mb-3"
        >
          {{ t('conveniosMarco.followFailed') }}
        </v-alert>
        <DataTable
          :columns="columns"
          :rows="inForce"
          :row-key="a => a.compraId"
          min-width="860px"
        >
          <template #cell:object="{ row }">
            <span class="obj">{{ row.object }}</span>
            <span class="obj__ref">{{ t('conveniosMarco.ref', { number: row.number, buyer: row.buyer }) }}</span>
            <span class="obj__links">
              <a
                :href="row.sourceUrl"
                target="_blank"
                rel="noopener"
              >{{ t('conveniosMarco.official') }}</a>
              <a
                v-if="row.storeUrl"
                :href="row.storeUrl"
                target="_blank"
                rel="noopener"
              >{{ t('conveniosMarco.store') }}</a>
            </span>
          </template>
          <template #cell:validUntil="{ row }">
            <span>
              <span class="until">{{ formatDate(row.validUntil) }}</span>
              <span
                class="until__left"
                :class="{ 'until__left--soon': row.daysLeft <= EXPIRY_STAGES[0] }"
              >{{ timeLeft(row.daysLeft) }}</span>
            </span>
          </template>
          <template #cell:extensions="{ row }">
            <a
              v-if="row.extensions.length"
              :href="row.extensions[0]!.url"
              target="_blank"
              rel="noopener"
            >{{ t('conveniosMarco.extended', { n: row.extensions.length }, row.extensions.length) }}</a>
            <span
              v-else
              class="u-muted"
            >{{ t('conveniosMarco.notExtended') }}</span>
          </template>
          <template #cell:follow="{ row }">
            <v-btn
              v-if="user"
              :variant="followed.includes(row.compraId) ? 'flat' : 'outlined'"
              :color="followed.includes(row.compraId) ? 'success' : undefined"
              :loading="saving === row.compraId"
              :aria-pressed="followed.includes(row.compraId)"
              :aria-label="t('conveniosMarco.followLabel', { object: row.object })"
              prepend-icon="mdi-bell-outline"
              size="small"
              @click="toggleFollow(row.compraId)"
            >
              {{ followed.includes(row.compraId) ? t('conveniosMarco.following') : t('conveniosMarco.follow') }}
            </v-btn>
            <v-btn
              v-else
              :to="loginTo"
              :aria-label="t('conveniosMarco.followLabel', { object: row.object })"
              variant="outlined"
              prepend-icon="mdi-bell-outline"
              size="small"
            >
              {{ t('conveniosMarco.follow') }}
            </v-btn>
          </template>
        </DataTable>
        <p class="block__foot">
          {{ t('conveniosMarco.checked', { date: formatDate(res?.data.checkedAt) }) }}
        </p>
      </section>

      <CollapsePanel
        v-if="expired.length"
        class="block"
        :title="t('conveniosMarco.expiredTitle', { n: expired.length })"
      >
        <DataTable
          :columns="expiredColumns"
          :rows="expired"
          :row-key="a => a.compraId"
          min-width="720px"
        >
          <template #cell:object="{ row }">
            <a
              :href="row.sourceUrl"
              target="_blank"
              rel="noopener"
            >{{ row.object }}</a>
            <span class="obj__ref">{{ t('conveniosMarco.ref', { number: row.number, buyer: row.buyer }) }}</span>
          </template>
          <template #cell:validUntil="{ row }">
            {{ formatDate(row.validUntil) }}
          </template>
          <template #cell:extensions="{ row }">
            {{ row.extensions.length || t('conveniosMarco.notExtended') }}
          </template>
        </DataTable>
      </CollapsePanel>

      <div class="block split">
        <section>
          <h2 class="block__h">
            {{ t('conveniosMarco.faqTitle') }}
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
        <div class="u-follow">
          <SourceList
            :title="t('conveniosMarco.sourcesTitle')"
            :sources="sources"
          />
          <p class="next">
            <NuxtLink :to="localePath('/guias/rupe')">{{ t('conveniosMarco.toRupe') }}</NuxtLink>
            <NuxtLink :to="localePath('/guias/compras-estatales')">{{ t('conveniosMarco.toGuide') }}</NuxtLink>
          </p>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped lang="scss">
.hero { background: var(--ink); color: var(--paper); padding-block: var(--s-7) var(--s-6); }
.hero__title { font-family: var(--font-display); margin: 0 0 var(--s-3); }
.hero__dek { margin: 0; max-width: 62ch; opacity: 0.85; }

/* `padding-block`, nunca el atajo `padding`: este elemento también lleva `.u-container`. */
.page { padding-block: var(--s-6) var(--s-9); }
.block + .block { margin-top: var(--s-7); }
.block__h { font-size: var(--t-lg); margin: 0 0 var(--s-2); }
.block__note { margin: 0 0 var(--s-4); max-width: 75ch; color: var(--text-muted); }
.block__foot { margin: var(--s-3) 0 0; font-size: var(--t-xs); color: var(--text-muted); }

.calls { display: grid; gap: var(--s-2); margin: 0; padding: 0; list-style: none; }
.calls li { display: flex; flex-wrap: wrap; column-gap: var(--s-3); }

.obj { display: block; font-weight: 600; }
.obj__ref { display: block; margin-top: var(--s-1); font-size: var(--t-xs); color: var(--text-muted); }
.obj__links { display: flex; flex-wrap: wrap; column-gap: var(--s-4); margin-top: var(--s-1); font-size: var(--t-xs); }
.until { display: block; font-weight: 600; white-space: nowrap; }
.until__left { display: block; font-size: var(--t-xs); color: var(--text-muted); }
.until__left--soon { color: rgb(var(--v-theme-error)); font-weight: 600; }

.split { display: grid; gap: var(--s-6); }
@media (min-width: 960px) { .split { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); align-items: start; } }
.faq { display: grid; gap: var(--s-4); margin: 0; }
.faq__q { font-weight: 600; }
.faq__a { margin: var(--s-1) 0 0; max-width: 75ch; color: var(--text-muted); }
.next { display: grid; gap: var(--s-2); margin: var(--s-5) 0 0; }
</style>
