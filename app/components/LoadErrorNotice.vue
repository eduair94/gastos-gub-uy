<script setup lang="ts">
/**
 * El aviso general de una página con datos que no cargaron.
 *
 * Unas 40 páginas leen `useFetch` sin mirar su error. Si la API fallaba mientras el lector
 * navegaba, mostraban su texto de lista vacía: «Todavía no hay sesiones resumidas». Este aviso lee
 * los errores de TODOS los pedidos de la página. Así ninguna página tiene que acordarse.
 */
const { t } = useI18n()
const { payload } = useNuxtApp()

// El servidor pinta el layout antes que la página y todavía no conoce sus errores. Mostrar el aviso
// recién al montar evita que el HTML del servidor y el del navegador difieran.
const mounted = ref(false)
onMounted(() => {
  mounted.value = true
})

const failed = computed(() => mounted.value && Object.values(payload._errors).some(isLoadFailure))

const retrying = ref(false)
async function retry() {
  retrying.value = true
  try {
    await refreshNuxtData()
  }
  finally {
    retrying.value = false
  }
}
</script>

<template>
  <div
    class="load-notice"
    role="status"
  >
    <div
      v-if="failed"
      class="u-container load-notice__in"
    >
      <v-alert
        type="warning"
        variant="tonal"
        density="compact"
      >
        {{ t('errors.generic.partial') }}
        <template #append>
          <v-btn
            variant="text"
            :loading="retrying"
            @click="retry"
          >
            {{ t('errors.generic.action') }}
          </v-btn>
        </template>
      </v-alert>
    </div>
  </div>
</template>

<style scoped lang="scss">
.load-notice__in { padding-block-start: var(--s-4); }

// La página ya muestra su propio panel de error, con su botón.
:global(#contenido:has(.load-error) > .load-notice) { display: none; }
</style>
