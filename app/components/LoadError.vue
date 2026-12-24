<script setup lang="ts">
/**
 * El panel de una lista que no cargó: dice que falló y ofrece reintentar.
 *
 * Catorce páginas lo armaban a mano. Seis no ofrecían reintentar y dos decían que el dato no
 * existía. Mientras está en pantalla, `LoadErrorNotice` se calla.
 */
const { t } = useI18n()
</script>

<template>
  <StatePanel
    class="load-error"
    :title="t('errors.generic.title')"
    :body="t('errors.generic.body')"
    :action-label="t('errors.generic.action')"
    @action="() => refreshNuxtData()"
  />
</template>
