<script setup lang="ts">
import type { ChatAnswer } from '~/utils/assistant/chats'
import { createMarkdown } from '~/utils/assistant/markdown'
import { cardKind } from '~/utils/assistant/site'

/** Una respuesta: el texto del modelo y, abajo, los registros del sitio que nombra. */
const props = defineProps<{
  answer: ChatAnswer
  /** Es de otra visita: los datos son de ese momento. */
  saved: boolean
  canFollow: boolean
}>()
const emit = defineEmits<{ ask: [question: string] }>()

const { t } = useI18n()
const localePath = useLocalePath()
const { track } = useAnalytics()
const siteUrl = String(useRuntimeConfig().public.siteUrl).replace(/\/$/, '')
const html = computed(() => createMarkdown(siteUrl)(props.answer.text))
// En la hora de quien lee: `formatDate` usa UTC, y a la noche la charla quedaba fechada al otro día.
const day = (value: string | number) => new Intl.DateTimeFormat(readerLocale(), { day: 'numeric', month: 'short', year: 'numeric' })
  .format(new Date(typeof value === 'string' ? `${value}T12:00:00Z` : value))
const dateOf = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) ? day(value) : value
const families = computed(() => (props.answer.families ?? []).map(family => t(`assistant.step.${family}`)).join(', '))

/** Un enlace del modelo a este sitio se abre sin recargar. */
function onClick(event: MouseEvent) {
  const link = (event.target as HTMLElement).closest<HTMLElement>('a[data-path]')
  if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.button) return
  event.preventDefault()
  track('assistant_result_open', { kind: cardKind(link.dataset.path!).key, source: 'text' })
  void navigateTo(localePath(link.dataset.path!))
}
</script>

<template>
  <div class="answer">
    <!-- El HTML sale de `createMarkdown`: descarta el HTML crudo, las imágenes y los enlaces que no son http. -->
    <!-- eslint-disable vue/no-v-html -->
    <div
      class="answer__text"
      data-testid="assistant-answer"
      @click="onClick"
      v-html="html"
    />
    <!-- eslint-enable vue/no-v-html -->

    <template
      v-for="(block, index) in answer.blocks"
      :key="index"
    >
      <figure
        v-if="block.kind === 'series'"
        class="answer__series"
      >
        <figcaption>{{ t(block.real ? 'assistant.byYearReal' : 'assistant.byYear') }}</figcaption>
        <LazyYearBars
          :data="block.points"
          :height="150"
        />
      </figure>
      <ul
        v-else
        class="answer__cards"
      >
        <li
          v-for="card in block.cards"
          :key="card.url"
        >
          <NuxtLink
            :to="localePath(card.url)"
            class="answer__card"
            @click="track('assistant_result_open', { kind: cardKind(card.url).key, source: 'card' })"
          >
            <span class="answer__kind">
              <v-icon size="14">{{ cardKind(card.url).icon }}</v-icon>
              {{ t(`assistant.card.${cardKind(card.url).key}`) }}<template v-if="card.date"> · {{ dateOf(card.date) }}</template>
            </span>
            <span class="answer__name">{{ card.title }}</span>
            <span
              v-if="card.detail"
              class="answer__detail"
            >{{ card.detail }}</span>
            <MoneyAmount
              v-if="card.amount"
              :amount="card.amount"
              size="sm"
              align="start"
            />
          </NuxtLink>
        </li>
      </ul>
    </template>

    <p class="answer__meta">
      <CopyButton
        :value="answer.text"
        :label="t('assistant.copy')"
        field="assistant_answer"
      />
      <span>
        <template v-if="families">{{ t('assistant.lookedIn', { places: families }) }}</template>
        <template v-if="saved"> {{ t('assistant.readAt', { date: day(answer.at) }) }}</template>
      </span>
    </p>

    <ul
      v-if="canFollow && answer.followUps?.length"
      class="answer__next"
    >
      <li
        v-for="question in answer.followUps"
        :key="question"
      >
        <button
          type="button"
          @click="emit('ask', question)"
        >
          {{ question }}
        </button>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.answer {
  display: grid;
  gap: var(--s-3);
  min-width: 0;
}

.answer__text {
  min-width: 0;
  font-size: var(--chat-text, var(--t-sm));
  line-height: 1.6;
  overflow-wrap: anywhere;
}

.answer__text :deep(> :first-child) { margin-top: 0; }
.answer__text :deep(> :last-child) { margin-bottom: 0; }
.answer__text :deep(p) { margin: 0 0 var(--s-3); }

.answer__text :deep(ul),
.answer__text :deep(ol) {
  margin: 0 0 var(--s-3);
  padding-left: var(--s-5);
}

.answer__text :deep(li + li) { margin-top: var(--s-1); }

.answer__text :deep(h3),
.answer__text :deep(h4) {
  margin: var(--s-4) 0 var(--s-2);
  font-family: var(--font-body);
  font-size: var(--t-base);
  font-weight: 600;
}

.answer__text :deep(a) { color: var(--celeste-deep); }

.answer__text :deep(code) {
  padding: 1px 4px;
  border-radius: var(--r-sm);
  background: var(--surface-sunken);
  font-family: var(--font-mono);
  font-size: 0.92em;
}

.answer__text :deep(pre) {
  margin: 0 0 var(--s-3);
  padding: var(--s-3);
  overflow-x: auto;
  border-radius: var(--r-md);
  background: var(--surface-sunken);
}

.answer__text :deep(.chat-table) {
  margin: 0 0 var(--s-3);
  overflow-x: auto;
}

.answer__text :deep(table) {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.9em;
}

.answer__text :deep(th),
.answer__text :deep(td) {
  padding: var(--s-1) var(--s-2);
  border-bottom: 1px solid var(--rule);
  text-align: start;
  vertical-align: top;
  overflow-wrap: normal;
}

.answer__text :deep(th) { font-weight: 600; }

.answer__series { margin: 0; }

.answer__series figcaption {
  margin-bottom: var(--s-1);
  color: var(--text-muted);
  font-size: var(--t-xs);
}

.answer__cards,
.answer__next {
  display: grid;
  gap: var(--s-2);
  margin: 0;
  padding: 0;
  list-style: none;
}

.answer__card {
  display: grid;
  gap: 2px;
  padding: var(--s-3);
  border: 1px solid var(--rule);
  border-radius: var(--r-md);
  color: var(--text);
  text-decoration: none;
  transition: border-color var(--dur) var(--ease);
}

.answer__card:hover { border-color: var(--celeste); }

.answer__kind,
.answer__detail,
.answer__meta {
  color: var(--text-muted);
  font-size: var(--t-xs);
}

.answer__kind {
  display: flex;
  align-items: center;
  gap: var(--s-1);
}

.answer__name {
  font-size: var(--t-sm);
  font-weight: 600;
  line-height: 1.35;
  overflow-wrap: anywhere;
}

.answer__card :deep(.money) { margin-top: var(--s-1); }

.answer__meta {
  display: flex;
  align-items: center;
  gap: var(--s-2);
  margin: 0;
}

.answer__next button {
  width: 100%;
  min-height: 36px;
  padding: var(--s-2) var(--s-3);
  border: 1px solid var(--rule);
  border-radius: var(--r-md);
  color: var(--celeste-deep);
  font-size: var(--t-sm);
  text-align: start;
}

.answer__next button:hover { background: var(--surface-sunken); }

@container (width >= 560px) {
  .answer__cards { grid-template-columns: repeat(2, 1fr); }
  .answer__card { height: 100%; }
}
</style>
