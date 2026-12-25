<script setup lang="ts">
/** Por qué las cifras de un año están incompletas. El texto sale de `useComparableYears`. */
defineProps<{ text: string }>()
</script>

<template>
  <p
    v-if="text"
    class="partial-year"
  >
    <v-icon
      size="16"
      aria-hidden="true"
    >
      mdi-progress-clock
    </v-icon>
    <span>{{ text }}</span>
  </p>
</template>

<style scoped>
.partial-year {
  display: flex;
  align-items: flex-start;
  gap: var(--s-2);
  min-width: 0;
  max-width: 65ch;
  margin: 0;
  font-size: var(--t-sm);
  line-height: 1.4;
  color: var(--alerta);
}
</style>
