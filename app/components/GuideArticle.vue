<script setup lang="ts">
/** Una guía de `app/data/guias.ts`: el texto a la izquierda, los enlaces y las fuentes al costado. */
import type { DataColumn } from '~/components/DataTable.vue'
import { GUIDE_SOURCES, PURCHASE_CAPS, type Guide } from '~/data/guias'

const props = defineProps<{ guide: Guide }>()

const { t, locale } = useI18n()
const localePath = useLocalePath()
const lang = computed(() => (locale.value === 'en' ? 'en' : 'es'))

type Cap = typeof PURCHASE_CAPS['rows'][number]
const capColumns = computed<DataColumn<Cap>[]>(() => [
  { key: 'name', label: t('guias.caps.procedure'), primary: true },
  { key: 'general', label: t('guias.caps.general'), align: 'end', mono: true },
  { key: 'departments', label: t('guias.caps.departments'), align: 'end', mono: true },
  { key: 'extended', label: t('guias.caps.extended'), align: 'end', mono: true },
])
/** En enero los topes de la tabla dejan de regir y ARCE publica otros. */
const oldCaps = new Date().getUTCFullYear() > PURCHASE_CAPS.year

const sources = computed(() => [...new Set(props.guide.sections.flatMap(s => s.sources))]
  .map(url => ({ outlet: 'ARCE', title: GUIDE_SOURCES[url]![lang.value], url })))

const breadcrumbLd = useBreadcrumbLd([{ name: t('nav.home'), path: '/' }, { name: props.guide.title[lang.value] }])
useSeo(() => ({
  title: props.guide.seoTitle[lang.value],
  description: props.guide.description[lang.value],
  path: props.guide.path,
  type: 'article',
  kicker: t('guias.kicker'),
  article: { publishedTime: `${props.guide.readOn}T12:00:00Z`, section: t('guias.kicker') },
  jsonLd: [
    breadcrumbLd,
    {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      'mainEntity': props.guide.faq.map(f => ({ '@type': 'Question', 'name': f.q[lang.value], 'acceptedAnswer': { '@type': 'Answer', 'text': f.a[lang.value] } })),
    },
  ],
}))
</script>

<template>
  <article>
    <v-sheet
      class="hero"
      tag="header"
    >
      <div class="u-container">
        <h1 class="hero__title">
          {{ guide.title[lang] }}
        </h1>
        <p class="hero__dek">
          {{ guide.lead[lang] }}
        </p>
        <dl class="facts">
          <div
            v-for="f in guide.facts"
            :key="f.label.es"
          >
            <dt>{{ f.label[lang] }}</dt>
            <dd>{{ f.value[lang] }}</dd>
          </div>
        </dl>
      </div>
    </v-sheet>

    <div class="u-container page">
      <div class="main">
        <section
          v-for="s in guide.sections"
          :id="s.id"
          :key="s.id"
          class="block"
        >
          <h2 class="block__h">
            {{ s.heading[lang] }}
          </h2>
          <p
            v-for="p in s.body"
            :key="p.es"
            class="prose"
          >
            {{ p[lang] }}
          </p>
          <template v-if="s.caps">
            <v-alert
              v-if="oldCaps"
              type="warning"
              variant="tonal"
              density="compact"
              class="mb-3"
            >
              {{ t('guias.caps.old', { year: PURCHASE_CAPS.year }) }}
              <a
                :href="PURCHASE_CAPS.source"
                target="_blank"
                rel="noopener"
              >{{ t('guias.caps.official') }}</a>
            </v-alert>
            <DataTable
              :columns="capColumns"
              :rows="PURCHASE_CAPS.rows"
              :row-key="r => r.key"
              min-width="620px"
            >
              <template #cell:name="{ row }">
                {{ row.name[lang] }}
              </template>
              <template #cell:general="{ row }">
                {{ formatMoney(row.general) }}
              </template>
              <template #cell:departments="{ row }">
                {{ formatMoney(row.departments) }}
              </template>
              <template #cell:extended="{ row }">
                {{ formatMoney(row.extended) }}
              </template>
            </DataTable>
            <p class="note">
              {{ t('guias.caps.note', { year: PURCHASE_CAPS.year }) }}
            </p>
          </template>
          <component
            :is="s.ordered ? 'ol' : 'ul'"
            v-if="s.items"
            class="items"
            :class="{ 'items--steps': s.ordered }"
          >
            <li
              v-for="item in s.items"
              :key="item.title.es"
            >
              <h3 class="items__h">
                {{ item.title[lang] }}
              </h3>
              <p class="items__p">
                {{ item.body[lang] }}
              </p>
            </li>
          </component>
        </section>

        <section class="block">
          <h2 class="block__h">
            {{ t('guias.faqTitle') }}
          </h2>
          <dl class="faq">
            <div
              v-for="f in guide.faq"
              :key="f.q.es"
            >
              <dt class="faq__q">
                {{ f.q[lang] }}
              </dt>
              <dd class="faq__a">
                {{ f.a[lang] }}
              </dd>
            </div>
          </dl>
        </section>
      </div>

      <aside class="rail u-follow">
        <h2 class="rail__h">
          {{ t('guias.nextTitle') }}
        </h2>
        <ul class="rail__links">
          <li
            v-for="n in guide.next"
            :key="n.to"
          >
            <NuxtLink :to="localePath(n.to)">
              {{ n.label[lang] }}
            </NuxtLink>
          </li>
        </ul>
        <SourceList
          :title="t('guias.sourcesTitle')"
          :sources="sources"
        />
        <p class="note">
          {{ t('guias.readOn', { date: formatDateLong(guide.readOn) }) }}
        </p>
      </aside>
    </div>
  </article>
</template>

<style scoped lang="scss">
.hero { background: var(--ink); color: var(--paper); padding-block: var(--s-7) var(--s-6); }
.hero__title { font-family: var(--font-display); margin: 0 0 var(--s-3); }
.hero__dek { margin: 0; max-width: 68ch; opacity: 0.85; }
.facts { display: flex; flex-wrap: wrap; gap: var(--s-4) var(--s-7); margin: var(--s-5) 0 0; }
.facts dt { font-size: var(--t-xs); opacity: 0.75; }
.facts dd { margin: 0; font-weight: 600; }

/* `padding-block`, nunca el atajo `padding`: este elemento también lleva `.u-container`. */
.page { display: grid; gap: var(--s-7); padding-block: var(--s-6) var(--s-9); }
.main { min-width: 0; }
@media (min-width: 960px) {
  .page { grid-template-columns: minmax(0, 1fr) 20rem; align-items: start; }
}
.block + .block { margin-top: var(--s-7); }
.block__h { font-size: var(--t-lg); margin: 0 0 var(--s-3); }
.prose { margin: 0 0 var(--s-3); max-width: 75ch; }
.note { margin: var(--s-3) 0 0; font-size: var(--t-xs); color: var(--text-muted); }

.items { display: grid; gap: var(--s-4) var(--s-6); margin: 0; padding: 0; list-style: none; }
.items__h { margin: 0; font-size: var(--t-base); font-weight: 600; }
.items__p { margin: var(--s-1) 0 0; max-width: 70ch; color: var(--text-muted); }
.items--steps { counter-reset: step; }
.items--steps > li { position: relative; padding-inline-start: 2.75rem; counter-increment: step; }
.items--steps > li::before {
  content: counter(step);
  position: absolute; inset-inline-start: 0; top: 0;
  display: grid; place-items: center; width: 1.9rem; height: 1.9rem;
  border: 1px solid var(--rule); border-radius: 50%;
  font-family: var(--font-mono); font-size: var(--t-sm);
}
.faq { display: grid; gap: var(--s-4) var(--s-6); margin: 0; }
.faq__q { font-weight: 600; }
.faq__a { margin: var(--s-1) 0 0; max-width: 70ch; color: var(--text-muted); }
@media (min-width: 720px) {
  .items, .faq { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
}
.rail__h { font-size: var(--t-sm); margin: 0 0 var(--s-2); }
.rail__links { display: grid; gap: var(--s-2); margin: 0 0 var(--s-6); padding: 0; list-style: none; }
</style>
