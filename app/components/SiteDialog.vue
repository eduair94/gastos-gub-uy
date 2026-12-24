<script setup lang="ts">
/**
 * El diálogo del sitio: `<v-dialog>` con nombre accesible y con el foco de vuelta en el botón que
 * lo abrió.
 *
 * `<v-dialog v-model>` no conoce ese botón. Al cerrar con Esc, el foco caía en el `<body>`, y quien
 * navega con teclado volvía a empezar desde arriba de la página.
 *
 *   <SiteDialog v-model="open" :label="t('filters.title')" max-width="560">…</SiteDialog>
 */
const open = defineModel<boolean>({ required: true })
defineProps<{ label: string }>()

let trigger: HTMLElement | null = null

// `sync`: hay que leer el foco antes de que Vuetify lo mueva adentro del diálogo.
watch(open, async (isOpen) => {
  if (import.meta.server) return
  if (isOpen) {
    const active = document.activeElement
    trigger = active instanceof HTMLElement && active !== document.body ? active : null
    return
  }
  const target = trigger
  trigger = null
  await nextTick()
  // Una acción del diálogo pudo llevar el foco a otra parte de la página: ahí se queda.
  const active = document.activeElement
  const lost = !active || active === document.body || active.closest('.v-overlay')
  if (lost && target?.isConnected) target.focus({ preventScroll: true })
}, { flush: 'sync', immediate: true })
</script>

<template>
  <v-dialog
    v-model="open"
    :aria-label="label"
  >
    <slot />
  </v-dialog>
</template>
