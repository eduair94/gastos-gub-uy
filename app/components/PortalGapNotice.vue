<script setup lang="ts">
/**
 * Aviso: faltan compras de 2026 de ocho organismos.
 *
 * El feed oficial las publica recién en enero (ver shared/integrated-buyers.ts). Un job las trae del
 * portal, del día más nuevo hacia atrás. El aviso dice desde qué día están y desaparece solo cuando
 * termina.
 */
const { t } = useI18n()
const { data } = await useFetch('/api/analytics/portal-coverage')

const coverage = computed(() => data.value?.data ?? null)
</script>

<template>
  <v-alert
    v-if="coverage && !coverage.complete"
    type="info"
    variant="tonal"
    class="mb-6"
    :title="t('portalGap.title')"
  >
    {{ t('portalGap.body') }}
    <template v-if="coverage.coveredFrom">
      {{ t('portalGap.since', { date: formatDate(coverage.coveredFrom) }) }}
    </template>
    {{ t('portalGap.effect') }}
  </v-alert>
</template>
