<script setup lang="ts">
/**
 * El estado de la ventana de un pronóstico: abierta o atrasada. Sin chip si todavía no empezó.
 * La regla vive en shared/forecast/window-display.ts.
 */
import type { WindowState } from '#shared/forecast/window-display'

defineProps<{ state: WindowState }>()
const { t } = useI18n()
</script>

<template>
  <v-chip
    v-if="state !== 'upcoming'"
    size="x-small"
    :color="state === 'overdue' ? 'error' : 'info'"
    variant="tonal"
    :title="t(`anticipacion.windowState.${state}Help`)"
  >
    {{ t(`anticipacion.windowState.${state}`) }}
  </v-chip>
</template>
