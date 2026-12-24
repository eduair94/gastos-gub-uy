<script setup lang="ts">
/**
 * El panel de una lista que no cargó: dice que falló y ofrece reintentar.
 *
 * Catorce páginas lo armaban a mano. Seis no ofrecían reintentar y dos decían que el dato no
 * existía. Mientras está en pantalla, `LoadErrorNotice` se calla.
 */
const { t } = useI18n()

// Sin conexión la falla no es nuestra, y la lista se pide sola cuando la conexión vuelve.
const online = useOnline()
watch(online, (isOnline) => {
  if (isOnline) void refreshNuxtData()
})
</script>

<template>
  <StatePanel
    class="load-error"
    :title="t('errors.generic.title')"
    :body="online ? t('errors.generic.body') : t('errors.generic.offline')"
    :action-label="t('errors.generic.action')"
    @action="() => refreshNuxtData()"
  />
</template>
