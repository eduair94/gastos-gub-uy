<script setup lang="ts">
/**
 * De qué registro salió un dato de contacto.
 *
 * El color va en el punto y el texto usa la tinta del contexto. Con el texto en color, la tabla
 * clara daba un contraste de 1,55 a 1,95 y el mínimo es 4,5.
 */
defineProps<{ methods: string[] }>()

const { t } = useI18n()

const LABELS = computed<Record<string, string>>(() => ({
  dei: 'DEI',
  rupe: 'RUPE',
  crawl4ai: t('contacts.source.website'),
  googleMaps: 'Google Maps',
  impo: 'IMPO',
}))
</script>

<template>
  <ul
    class="srcbadges"
    :aria-label="t('contacts.table.sources')"
  >
    <li
      v-for="m in methods"
      :key="m"
      class="srcbadge"
      :class="`is-${m}`"
    >
      {{ LABELS[m] ?? m }}
    </li>
  </ul>
</template>

<style scoped>
.srcbadges { display: flex; flex-wrap: wrap; gap: var(--s-1); margin: 0; padding: 0; list-style: none; }
.srcbadge {
  --dot: var(--text-muted);
  display: inline-flex;
  align-items: center;
  gap: var(--s-1);
  font-size: var(--t-xs);
  line-height: 1;
  padding: 3px 7px;
  border-radius: var(--r-full);
  border: 1px solid color-mix(in srgb, currentcolor 28%, transparent);
  white-space: nowrap;
}
.srcbadge::before { content: ''; width: 6px; height: 6px; border-radius: 50%; background: var(--dot); }
.is-dei { --dot: #3f9d68; }
.is-rupe { --dot: #3b93b3; }
.is-crawl4ai { --dot: #b98d1f; }
.is-googleMaps { --dot: #b06ab0; }
.is-impo { --dot: #8686a8; }
</style>
