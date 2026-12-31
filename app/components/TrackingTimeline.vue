<script setup lang="ts">
/** La cronología de un seguimiento. El tipo de hecho dice de dónde sale: un titular no es un dato oficial. */
import type { TrackingEventKind, TrackingSource } from '#shared/types/tracking'

defineProps<{
  events: { key: string, date: string, kind: TrackingEventKind, text: string, textEn: string | null, sources: TrackingSource[] }[]
}>()

const { t, locale } = useI18n()
/** Un titular no se traduce: es la frase del medio. */
const translated = (e: { textEn: string | null }) => locale.value === 'en' && !!e.textEn
</script>

<template>
  <v-timeline
    side="end"
    align="start"
    density="compact"
    dot-color="primary"
    size="x-small"
    truncate-line="both"
  >
    <v-timeline-item
      v-for="e in events"
      :key="e.key"
    >
      <p class="ev__meta">
        <time :datetime="e.date">{{ formatDate(e.date) }}</time> · {{ t(`trackings.kind.${e.kind}`) }}
      </p>
      <p
        class="ev__text"
        :lang="translated(e) ? undefined : 'es'"
      >
        {{ translated(e) ? e.textEn : e.text }}
      </p>
      <p class="ev__src">
        <a
          v-for="s in e.sources"
          :key="s.url"
          :href="s.url"
          target="_blank"
          rel="noopener"
        >{{ s.name }}</a>
      </p>
    </v-timeline-item>
  </v-timeline>
</template>

<style scoped>
.v-timeline { justify-content: start; grid-template-columns: auto auto minmax(0, 1fr); }
.ev__meta { margin: 0; font-family: var(--font-mono); font-size: var(--t-xs); color: var(--text-muted); }
.ev__text { margin: var(--s-1) 0 0; font-size: var(--t-base); line-height: 1.5; overflow-wrap: anywhere; }
.ev__src { display: flex; flex-wrap: wrap; gap: 0 var(--s-4); margin: 0; }
.ev__src a { display: inline-flex; align-items: center; min-height: 24px; font-size: var(--t-sm); color: var(--celeste-deep); }
</style>
