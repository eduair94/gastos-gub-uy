<script setup lang="ts">
/** Los puntos de una lista del pliego, para marcar los que la persona ya cumple. */
const props = defineProps<{ title: string, points: string[], counted: (met: number, total: number) => string }>()
/** Los textos marcados de todo el llamado: las dos listas comparten el modelo. */
const checked = defineModel<string[]>({ required: true })

const unique = computed(() => [...new Set(props.points)])
const met = computed(() => unique.value.filter(point => checked.value.includes(point)).length)
</script>

<template>
  <div
    class="checklist"
    role="group"
    :aria-label="title"
  >
    <div class="checklist__head">
      <h3>{{ title }}</h3>
      <p
        class="checklist__count"
        :class="{ 'checklist__count--all': met === unique.length }"
        aria-live="polite"
      >
        {{ counted(met, unique.length) }}
      </p>
    </div>
    <v-checkbox
      v-for="point in unique"
      :key="point"
      v-model="checked"
      :value="point"
      :label="point"
      lang="es"
      density="compact"
      color="primary"
      hide-details
      class="checklist__point"
    />
  </div>
</template>

<style scoped>
.checklist { margin-bottom: var(--s-4); }
.checklist__head { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: var(--s-1) var(--s-3); margin-bottom: var(--s-1); }
.checklist__head h3 {
  font-family: var(--font-mono);
  font-size: var(--t-xs);
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--text-muted);
  margin: 0;
}
.checklist__count { margin: 0; font-size: var(--t-sm); font-weight: 600; color: var(--celeste-deep); }
.checklist__count--all { color: var(--verde); }
.checklist__point :deep(.v-selection-control) { align-items: flex-start; min-height: 0; }
.checklist__point :deep(.v-label) { padding-block: var(--s-1); line-height: 1.45; opacity: 1; white-space: normal; }
</style>
