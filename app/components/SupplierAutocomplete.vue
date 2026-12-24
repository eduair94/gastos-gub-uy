<script setup lang="ts">
/**
 * Busca un proveedor entre los ~44.000 del registro, por nombre o por RUT.
 *
 * El filtro anterior ofrecía una lista fija de 1.000 nombres: SACEEM daba «Sin opciones». El valor
 * es el RUT, que junta las dos grafías del registro. Ver `shared/utils/supplier-id.ts`.
 */
import { isSupplierId } from '#shared/utils/supplier-id'
import type { EntityOption } from './EntityAutocomplete.vue'

defineProps<{ modelValue: string[] }>()
const emit = defineEmits<{ 'update:modelValue': [string[]] }>()
const { t } = useI18n()
const { counted } = useCounted()

async function fetchOptions(q: string): Promise<EntityOption[]> {
  const res = await $fetch<{ data: SupplierRow[] }>('/api/suppliers/autocomplete', { query: { search: q, limit: 20 } })
  return supplierOptions(res.data).map(o => ({
    value: o.value,
    title: o.name,
    sub: o.contracts ? counted('contracts', o.contracts) : undefined,
  }))
}

/** Los nombres de los ids que llegan en el enlace. Un nombre ya es su propia etiqueta. */
async function hydrate(values: string[]): Promise<Record<string, string>> {
  const ids = values.filter(isSupplierId)
  if (!ids.length) return {}
  const res = await $fetch<{ data: SupplierRow[] }>('/api/suppliers/autocomplete', { query: { ids: ids.join(',') } })
  const names: Record<string, string> = {}
  for (const row of res.data) names[row.value] ??= row.label
  for (const o of supplierOptions(res.data)) names[o.value] ??= o.name
  return names
}
</script>

<template>
  <EntityAutocomplete
    :model-value="modelValue"
    :fetch-options="fetchOptions"
    :hydrate="hydrate"
    :placeholder="t('filters.supplierPlaceholder')"
    source="supplier"
    @update:model-value="v => emit('update:modelValue', v)"
  />
</template>
