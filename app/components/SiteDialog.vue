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
watch(open, (isOpen) => {
  if (!isOpen || import.meta.server) return
  const active = document.activeElement
  trigger = active instanceof HTMLElement && active !== document.body ? active : null
}, { flush: 'sync', immediate: true })

function restoreFocus() {
  const target = trigger
  trigger = null
  // Una acción del diálogo pudo llevar el foco a otra parte: ahí se queda.
  if (document.activeElement === document.body && target?.isConnected) target.focus({ preventScroll: true })
}
</script>

<template>
  <v-dialog
    v-model="open"
    :aria-label="label"
    @after-leave="restoreFocus"
  >
    <slot />
  </v-dialog>
</template>
