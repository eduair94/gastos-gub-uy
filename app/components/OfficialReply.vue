<script setup lang="ts">
/**
 * Qué contestó el organismo sobre el precio, cuando el sitio le pidió los documentos (Ley 18.381).
 *
 * Muestra la causa y la cita textual. No agrega una conclusión propia: el lector ve las palabras del
 * organismo al lado de la alerta.
 */
import type { PublicInfoRequest } from '#shared/info-requests/views'

defineProps<{ request?: PublicInfoRequest | null | undefined }>()
const { t } = useI18n()
</script>

<template>
  <section
    v-if="request?.findings?.length"
    class="oreply"
  >
    <h3 class="oreply__h">
      {{ t('infoRequest.site.reply') }}
    </h3>
    <p class="oreply__p u-muted">
      {{ t('infoRequest.site.replyDek', { authority: request.authorityName }) }}
    </p>
    <figure
      v-for="f in request.findings"
      :key="f.item + f.quote"
      class="oreply__item"
    >
      <figcaption>
        <strong>{{ t(`infoRequest.cause.${f.cause}`) }}</strong>
        <span class="u-muted"> · {{ f.item }} · {{ t('infoRequest.site.on', { date: formatDate(f.at) }) }}</span>
      </figcaption>
      <blockquote lang="es">
        «{{ f.quote }}»
      </blockquote>
    </figure>
  </section>
</template>

<style scoped>
.oreply {
  display: grid;
  gap: var(--s-2);
  min-width: 0;
  max-width: 76ch;
  padding: var(--s-3);
  border: 1px solid var(--rule);
  border-radius: var(--r-md);
  background: var(--surface-sunken);
  font-size: var(--t-sm);
  line-height: 1.55;
}
.oreply__h { margin: 0; font-size: var(--t-sm); font-weight: 700; }
.oreply__p { margin: 0; }
.oreply__item { display: grid; gap: var(--s-1); margin: 0; overflow-wrap: anywhere; }
.oreply__item blockquote { margin: 0; padding-left: var(--s-3); border-left: 2px solid var(--rule-strong); }
</style>
