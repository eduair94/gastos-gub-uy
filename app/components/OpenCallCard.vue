<script setup lang="ts">
import { organismLabel } from '#shared/organism-body'

interface OpenCallLite {
  compraId: string
  title: string
  /** Qué se compra. El feed titula con el número de expediente. */
  subject?: string
  buyer?: { id?: string, name?: string }
  procurementMethodDetails?: string
  status?: string
  tenderPeriod?: { endDate?: string | Date | null }
  publishDate?: string | Date | null
}

const props = defineProps<{ call: OpenCallLite }>()
const { t } = useI18n()
const localePath = useLocalePath()

const status = computed(() => callStatus(props.call))
const isPast = computed(() => isCallPast(props.call))

const heading = computed(() => props.call.subject || props.call.title)
/** El número de expediente, o el tipo de procedimiento cuando el número ya es el encabezado. */
const reference = computed(() => heading.value === props.call.title ? props.call.procurementMethodDetails : props.call.title)
const endDate = computed(() => props.call.tenderPeriod?.endDate ?? null)
</script>

<template>
  <NuxtLink
    :to="localePath(`/llamados/${call.compraId}`)"
    class="occard panel"
  >
    <div class="occard__top">
      <span
        class="tag"
        :class="status.tone"
      >{{ t(status.key) }}</span>
      <span
        v-if="reference"
        class="occard__method u-mono"
      >{{ reference }}</span>
    </div>
    <h3 class="occard__title u-clamp-2">
      {{ heading }}
    </h3>
    <p
      v-if="call.buyer?.name"
      class="occard__buyer u-truncate"
    >
      {{ organismLabel(call.buyer.id, call.buyer.name) }}
    </p>
    <div class="occard__foot">
      <span class="occard__deadline">
        <v-icon size="15">mdi-calendar-clock</v-icon>
        <template v-if="endDate">{{ t(isPast ? 'llamados.closedOn' : 'llamados.closes') }} {{ formatDateTime(endDate) }}</template>
        <template v-else>{{ t('llamados.noDeadline') }}</template>
      </span>
    </div>
  </NuxtLink>
</template>

<style scoped>
.occard {
  display: flex;
  flex-direction: column;
  gap: var(--s-2);
  padding: var(--s-4);
  text-decoration: none;
  color: var(--text);
  transition: border-color var(--dur) var(--ease), transform var(--dur) var(--ease);
}

.occard:hover {
  border-color: var(--celeste);
}

.occard__top {
  display: flex;
  align-items: center;
  gap: var(--s-2);
  flex-wrap: wrap;
}

.occard__method {
  font-size: var(--t-xs);
  color: var(--text-muted);
}

.occard__title {
  font-family: var(--font-display);
  font-weight: 700;
  font-size: var(--t-base);
  line-height: 1.3;
  margin: 0;
}

.occard__buyer {
  font-size: var(--t-sm);
  color: var(--text-muted);
  margin: 0;
}

.occard__foot {
  margin-top: auto;
  padding-top: var(--s-2);
}

.occard__deadline {
  display: inline-flex;
  align-items: center;
  gap: var(--s-1);
  font-family: var(--font-mono);
  font-size: var(--t-xs);
  color: var(--text-muted);
}
</style>
