<script setup lang="ts">
/**
 * El historial de los pedidos de información (Ley 18.381) que envió el sitio.
 *
 * Existe para que cualquiera los siga: a quién, cuándo, hasta cuándo tiene plazo y qué contestó.
 * «Plazo vencido» sólo dice que pasó la fecha. «Sin respuesta» lo decide el servidor, con el buzón
 * revisado: esta página no lo deduce.
 */
import { ANOMALY_DOCUMENTS } from '#shared/info-request'
import { LAW_URL } from '#shared/info-requests/note'
import { LEDGER_GROUPS, type LedgerGroup, type LedgerStatus, type RequestLedger } from '#shared/info-requests/views'

const { t, locale } = useI18n()
const localePath = useLocalePath()
const route = useRoute()
const router = useRouter()

/** Las compras que se ven sin abrir el panel. */
const SHOWN = 3
const TONES: Record<LedgerStatus, string> = {
  sent: 'celeste', expired: 'neutral', overdue: 'alerta', answered: 'activo', denied: 'alerta', redirected: 'neutral',
}

/** El filtro vive en la dirección: el enlace que alguien comparte muestra lo mismo. */
interface View { page: number, group: LedgerGroup | '', authority: string | null }
const view = computed<View>(() => ({
  page: pageFromQuery(route.query.page),
  group: LEDGER_GROUPS.find(g => g === queryText(route.query.estado)) ?? '',
  authority: queryText(route.query.organismo) || null,
}))
function show(change: Partial<View>) {
  const next = { ...view.value, page: 1, ...change }
  router.replace({ query: {
    ...(next.group ? { estado: next.group } : {}),
    ...(next.authority ? { organismo: next.authority } : {}),
    ...(next.page > 1 ? { page: String(next.page) } : {}),
  } })
}
const page = computed({ get: () => view.value.page, set: value => show({ page: value }) })
const group = computed({ get: () => view.value.group, set: value => show({ group: value }) })
const authority = computed({ get: () => view.value.authority, set: value => show({ authority: value }) })

const { data: res, pending, error } = await useFetch<{ data: RequestLedger }>('/api/info-requests', {
  query: computed(() => ({
    page: page.value,
    ...(group.value ? { status: group.value } : {}),
    ...(authority.value ? { authority: authority.value } : {}),
  })),
})

const ledger = computed(() => res.value?.data ?? null)
const requests = computed(() => ledger.value?.requests ?? [])
const totals = computed(() => ledger.value?.totals ?? null)
const filtered = computed(() => !!group.value || !!authority.value)

const stats = computed(() => totals.value
  ? [
      { key: 'requests', value: formatNumber(totals.value.requests), label: t('pedidos.stats.requests'), hint: t('pedidos.stats.purchases', { n: formatNumber(totals.value.purchases) }, totals.value.purchases) },
      ...LEDGER_GROUPS.map(key => ({ key, value: formatNumber(totals.value![key]), label: t(`pedidos.stats.${key}`), hint: t(`pedidos.stats.${key}Hint`) })),
    ]
  : [])
const groupItems = computed(() => [
  { value: '' as const, title: t('pedidos.filter.all') },
  ...LEDGER_GROUPS.map(value => ({ value, title: t(`pedidos.filter.${value}`) })),
])
const authorityItems = computed(() => (ledger.value?.authorities ?? []).map(a => ({ value: a.key, title: `${a.name} (${formatNumber(a.requests)})` })))

const orgLd = useOrgLd()
useSeo(() => ({
  title: t('seo.pedidosInformacion.title'),
  description: t('seo.pedidosInformacion.description'),
  path: '/analytics/pedidos-informacion',
  pages: ledger.value?.pagination.totalPages ?? null,
  noindex: filtered.value,
  kicker: 'Ley 18.381',
  jsonLd: [
    {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      'name': t('seo.pedidosInformacion.title'),
      'description': t('seo.pedidosInformacion.description'),
      'publisher': orgLd,
    },
    orgLd,
  ],
}))
</script>

<template>
  <div class="u-container ped">
    <header class="ped__hero">
      <p class="u-eyebrow">
        {{ t('pedidos.eyebrow') }}
      </p>
      <h1>{{ t('pedidos.title') }}</h1>
      <p class="u-lead ped__lead">
        {{ t('pedidos.lead') }}
      </p>
    </header>

    <StatBand
      v-if="totals"
      :items="stats"
      :columns="4"
    />

    <h2 class="ped__h">
      {{ t('pedidos.list') }}
    </h2>
    <div class="ped__filters">
      <v-chip-group
        v-model="group"
        mandatory
        color="primary"
        :aria-label="t('pedidos.filter.status')"
      >
        <v-chip
          v-for="g in groupItems"
          :key="g.value"
          :value="g.value"
          filter
          variant="outlined"
        >
          {{ g.title }}
        </v-chip>
      </v-chip-group>
      <v-select
        v-model="authority"
        :items="authorityItems"
        :label="t('pedidos.filter.authority')"
        :placeholder="t('pedidos.filter.authorityExample')"
        density="compact"
        variant="outlined"
        clearable
        hide-details
        class="ped__authority"
      />
    </div>

    <PaginatedList
      v-model:page="page"
      :total-pages="ledger?.pagination.totalPages ?? 1"
      :nofollow="filtered"
    >
      <LoadError v-if="error" />
      <SkeletonList
        v-else-if="pending && !requests.length"
        :rows="4"
        variant="cards"
        :card-height="150"
      />
      <StatePanel
        v-else-if="!requests.length"
        level="p"
        :title="t(filtered ? 'pedidos.empty.filtered' : 'pedidos.empty.none')"
      />
      <ol
        v-else
        class="ped__list"
      >
        <li
          v-for="r in requests"
          :key="r.purchases[0]?.compraId"
          class="ped__req"
        >
          <div class="ped__who">
            <h3>{{ r.authorityName }}</h3>
            <div class="chip-row">
              <span
                class="tag"
                :class="`tag--${TONES[r.status]}`"
              >{{ t(`pedidos.status.${r.status}`) }}</span>
              <span
                v-if="r.extended"
                class="tag tag--neutral"
              >{{ t('pedidos.extended') }}</span>
            </div>
            <dl class="ped__dates">
              <div>
                <dt>{{ t('pedidos.sentAt') }}</dt>
                <dd class="u-mono">
                  {{ formatDate(r.sentAt) }}
                </dd>
              </div>
              <div v-if="r.dueAt">
                <dt>{{ t('pedidos.dueAt') }}</dt>
                <dd class="u-mono">
                  {{ formatDate(r.dueAt) }}
                </dd>
              </div>
              <div v-if="r.repliedAt">
                <dt>{{ t('pedidos.repliedAt') }}</dt>
                <dd class="u-mono">
                  {{ formatDate(r.repliedAt) }}
                </dd>
              </div>
            </dl>
            <p
              v-if="r.externalUrl || r.noteId"
              class="ped__links"
            >
              <a
                v-if="r.externalUrl"
                :href="r.externalUrl"
                target="_blank"
                rel="noopener external"
              >{{ t('infoRequest.site.link') }}</a>
              <NuxtLink
                v-if="r.noteId"
                :to="localePath(`/investigaciones/sin-respuesta/${r.noteId}`)"
              >{{ t('infoRequest.site.note') }}</NuxtLink>
            </p>
          </div>

          <div class="ped__what">
            <p class="ped__count">
              {{ t('pedidos.purchases', { n: formatNumber(r.purchases.length) }, r.purchases.length) }}
            </p>
            <PedidoCompras :purchases="r.purchases.slice(0, SHOWN)" />
            <CollapsePanel
              v-if="r.purchases.length > SHOWN"
              size="sm"
              :title="t('pedidos.more', { n: formatNumber(r.purchases.length - SHOWN) }, r.purchases.length - SHOWN)"
            >
              <PedidoCompras :purchases="r.purchases.slice(SHOWN)" />
            </CollapsePanel>
          </div>
        </li>
      </ol>
    </PaginatedList>

    <div class="ped__guide">
      <section class="ped__box">
        <h2>{{ t('pedidos.asked.title') }}</h2>
        <p>{{ t('pedidos.asked.dek') }}</p>
        <ul lang="es">
          <li
            v-for="document in ANOMALY_DOCUMENTS"
            :key="document"
          >
            {{ document }}
          </li>
        </ul>
      </section>
      <section class="ped__box">
        <h2>{{ t('pedidos.follow.title') }}</h2>
        <ul>
          <li>{{ t('pedidos.follow.term') }}</li>
          <li>{{ t('pedidos.follow.late') }}</li>
          <li>{{ t('pedidos.follow.answer') }}</li>
          <li>{{ t('pedidos.follow.yours') }}</li>
        </ul>
        <p>
          <a
            :href="LAW_URL"
            target="_blank"
            rel="noopener external"
          >{{ t('overdueNote.lawLink') }}</a>
        </p>
      </section>
    </div>

    <p class="ped__foot">
      {{ t('pedidos.disclaimer') }}
      <NuxtLink :to="localePath('/analytics/unexplained')">
        {{ t('pedidos.toUnexplained') }}
      </NuxtLink>
    </p>
    <p
      v-if="locale === 'en'"
      class="ped__foot"
    >
      {{ t('pedidos.spanish') }}
    </p>
  </div>
</template>

<style scoped>
.ped { padding-block: var(--s-6) var(--s-8); }
.ped__hero h1 { margin: var(--s-2) 0 var(--s-3); font-size: clamp(1.7rem, 6vw, var(--t-3xl)); line-height: 1.1; }
.ped__lead { max-width: 80ch; margin: 0; color: var(--text-muted); }

.ped__guide { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--s-4); margin-top: var(--s-6); }
.ped__box { padding: var(--s-4) var(--s-5); border: 1px solid var(--rule); border-radius: var(--r-lg); background: var(--surface); font-size: var(--t-sm); line-height: 1.55; }
.ped__box h2 { margin: 0 0 var(--s-2); font-size: var(--t-md); }
.ped__box p { margin: 0 0 var(--s-2); }
.ped__box ul { display: grid; gap: var(--s-1); margin: 0 0 var(--s-2); padding-left: var(--s-5); }

.ped__h { margin: var(--s-6) 0 var(--s-2); font-size: var(--t-xl); }
.ped__filters { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--s-3); margin-bottom: var(--s-4); }
.ped__authority { flex: 0 1 360px; min-width: min(100%, 260px); }

.ped__list { display: grid; gap: var(--s-3); margin: 0; padding: 0; list-style: none; }
.ped__req {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--s-4) var(--s-5);
  padding: var(--s-4) var(--s-5);
  border: 1px solid var(--rule);
  border-radius: var(--r-lg);
  background: var(--surface);
}
.ped__who { display: grid; align-content: start; gap: var(--s-3); min-width: 0; }
.ped__who h3 { margin: 0; font-size: var(--t-md); line-height: 1.3; }
.ped__dates { display: flex; flex-wrap: wrap; gap: var(--s-2) var(--s-5); margin: 0; font-size: var(--t-sm); }
.ped__dates dt { font-size: var(--t-xs); color: var(--text-muted); }
.ped__dates dd { margin: 0; }
.ped__links { display: flex; flex-wrap: wrap; gap: var(--s-2) var(--s-4); margin: 0; font-size: var(--t-sm); }
.ped__what { display: grid; align-content: start; gap: var(--s-3); min-width: 0; }
.ped__count { margin: 0; font-size: var(--t-xs); color: var(--text-muted); }

.ped a { color: var(--celeste-deep); }
.ped__foot { max-width: 88ch; margin: var(--s-5) 0 0; font-size: var(--t-xs); line-height: 1.6; color: var(--text-muted); }

@media (max-width: 760px) {
  .ped__guide,
  .ped__req { grid-template-columns: minmax(0, 1fr); }
  .ped__box,
  .ped__req { padding: var(--s-4); }
  .ped__authority { flex-basis: 100%; }
}
</style>
