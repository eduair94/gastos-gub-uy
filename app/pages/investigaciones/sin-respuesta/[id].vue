<script setup lang="ts">
/**
 * La nota de un pedido de información (Ley 18.381) que venció sin respuesta.
 *
 * El texto llega armado de shared/info-requests/note.ts: es el mismo que el dueño revisó en el aviso.
 * No lo reescribas acá. «Qué no sabemos» va con el mismo peso visual que el resto.
 */
import { LAW_URL } from '#shared/info-requests/note'
import type { PublicNote } from '#shared/info-requests/views'

const route = useRoute()
const { locale, t } = useI18n()
const localePath = useLocalePath()

const { data: res, error } = await useFetch<{ data: PublicNote }>(`/api/info-requests/notes/${route.params.id}`)
throwDetailFetchError(error.value, !!res.value?.data, 'Nota no encontrada')

const item = computed(() => res.value!.data)
const note = computed(() => item.value.note)

const orgLd = useOrgLd()
const breadcrumbLd = useBreadcrumbLd([
  { name: 'Investigaciones', path: '/investigaciones' },
  { name: note.value.title },
])

useSeo(() => ({
  title: note.value.title,
  description: note.value.lead.slice(0, 155),
  path: item.value.path,
  type: 'article',
  kicker: t('overdueNote.kicker'),
  defaultLocaleOnly: true,
  noindex: !!item.value.example,
  jsonLd: [
    {
      '@context': 'https://schema.org',
      '@type': 'Article',
      'headline': note.value.title,
      'description': note.value.lead.slice(0, 155),
      'author': orgLd,
      'publisher': orgLd,
      'datePublished': item.value.noteAt,
    },
    breadcrumbLd,
  ],
}))
</script>

<template>
  <div class="inv">
    <InvCover
      tone="celeste"
      :kicker="t('overdueNote.kicker')"
      :title="note.title"
      :dek="note.lead"
      :fields="[
        { label: t('overdueNote.asked'), value: formatDate(item.sentAt) },
        { label: t('overdueNote.due'), value: formatDate(item.dueAt) },
        { label: t('overdueNote.published'), value: formatDate(item.noteAt) },
      ]"
    />

    <InvSection
      v-if="item.example || note.update || locale === 'en'"
      alt
    >
      <div class="inv-prose">
        <p v-if="item.example">
          <strong>{{ t('overdueNote.example') }}</strong>
        </p>
        <p v-if="note.update">
          <strong lang="es">{{ note.update }}</strong>
        </p>
        <p v-if="locale === 'en'">
          {{ t('overdueNote.spanish') }}
        </p>
      </div>
    </InvSection>

    <InvSection :title="t('overdueNote.purchases')">
      <div
        v-for="p in note.purchases"
        :key="p.compraId"
        class="inv-prose sr__purchase"
        lang="es"
      >
        <h3>{{ p.heading }}</h3>
        <p
          v-for="fact in p.facts"
          :key="fact"
        >
          {{ fact }}
        </p>
        <p
          v-if="!item.example"
          class="sr__links"
        >
          <NuxtLink :to="localePath(`/contracts/${encodeURIComponent(p.releaseId)}`)">{{ t('overdueNote.record') }}</NuxtLink>
          <a
            :href="p.officialUrl"
            target="_blank"
            rel="noopener external"
          >{{ t('overdueNote.official') }}</a>
        </p>
      </div>
    </InvSection>

    <InvSection
      alt
      :title="t('overdueNote.documents')"
    >
      <div
        class="inv-prose"
        lang="es"
      >
        <ul class="sr__list">
          <li
            v-for="document in note.asked"
            :key="document"
          >
            {{ document }}
          </li>
        </ul>
      </div>
    </InvSection>

    <InvSection :title="t('overdueNote.law')">
      <InvFinding
        v-for="l in note.law"
        :key="l.cite"
        lang="es"
        :kicker="l.cite"
        :law="`«${l.quote}»`"
      />
      <div class="inv-prose">
        <p>
          <a
            :href="LAW_URL"
            target="_blank"
            rel="noopener external"
          >{{ t('overdueNote.lawLink') }}</a>
        </p>
      </div>
    </InvSection>

    <InvSection
      alt
      :title="t('overdueNote.limits')"
    >
      <div
        class="inv-prose"
        lang="es"
      >
        <p
          v-for="limit in note.limits"
          :key="limit"
        >
          {{ limit }}
        </p>
      </div>
    </InvSection>
  </div>
</template>

<style scoped>
.sr__purchase { overflow-wrap: anywhere; }
.sr__purchase + .sr__purchase { margin-top: var(--s-6); }
.sr__purchase h3 { margin-bottom: var(--s-2); }
.sr__list { padding-left: var(--s-5); }
.sr__links { display: flex; flex-wrap: wrap; gap: var(--s-2) var(--s-4); }
</style>
