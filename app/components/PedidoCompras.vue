<script setup lang="ts">
/** Las compras de un pedido del historial, con lo que contestó el organismo. La cita está en la ficha. */
import type { LedgerPurchase } from '#shared/info-requests/views'

defineProps<{ purchases: LedgerPurchase[] }>()
const { t } = useI18n()
const localePath = useLocalePath()
</script>

<template>
  <ul class="pcomp">
    <li
      v-for="p in purchases"
      :key="p.compraId"
    >
      <NuxtLink :to="localePath(`/contracts/${encodeURIComponent(p.releaseId)}`)">
        <span lang="es">{{ p.items.join(', ') || t('pedidos.purchase', { id: p.compraId }) }}</span>
      </NuxtLink>
      <p class="pcomp__meta">
        <span lang="es">{{ p.organism }}</span> · {{ t('pedidos.purchase', { id: p.compraId }) }}
      </p>
      <p
        v-if="p.causes.length"
        class="pcomp__reply"
      >
        <strong>{{ t('infoRequest.answered') }}:</strong> {{ p.causes.map(cause => t(`infoRequest.cause.${cause}`)).join('. ') }}
      </p>
    </li>
  </ul>
</template>

<style scoped>
.pcomp { display: grid; gap: var(--s-3); margin: 0; padding: 0; list-style: none; font-size: var(--t-sm); line-height: 1.4; }
.pcomp li { min-width: 0; overflow-wrap: anywhere; }
.pcomp a { color: var(--celeste-deep); font-weight: 600; }
.pcomp__meta { margin: 2px 0 0; font-size: var(--t-xs); color: var(--text-muted); }
.pcomp__reply { margin: var(--s-1) 0 0; font-size: var(--t-xs); }
</style>
