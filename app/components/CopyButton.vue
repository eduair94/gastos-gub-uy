<script setup lang="ts">
// Botón de copiar para un dato que la gente pega en otro lado: nombre, RUT, domicilio, correo.
const props = defineProps<{
  value: string
  /** Qué se copia, para el lector de pantalla: «Copiar RUT». */
  label: string
  /** Nombre del campo para la medición. Sin él, el botón no mide. */
  field?: string
  /** Muestra el texto junto al ícono. */
  showLabel?: boolean
}>()

const { t } = useI18n()
const { track } = useAnalytics()
const { copied, copy } = useCopy()
const text = computed(() => (copied.value ? t('contactPanel.copied') : props.label))

async function onClick() {
  const ok = await copy(props.value)
  if (ok && props.field) track('content_copy', { field: props.field })
}
</script>

<template>
  <button
    type="button"
    class="copybtn"
    :title="text"
    :aria-label="text"
    @click="onClick"
  >
    <v-icon size="14">
      {{ copied ? 'mdi-check' : 'mdi-content-copy' }}
    </v-icon>
    <span v-if="showLabel">{{ text }}</span>
  </button>
</template>

<style scoped>
.copybtn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--s-1);
  flex: none;
  min-width: 28px;
  min-height: 24px;
  padding: 2px 6px;
  border: 1px solid var(--rule);
  border-radius: var(--r-sm);
  background: transparent;
  color: var(--text-muted);
  font-family: inherit;
  font-size: var(--t-xs);
  cursor: pointer;
}

.copybtn:hover { background: var(--surface-sunken); color: var(--text); }
</style>
