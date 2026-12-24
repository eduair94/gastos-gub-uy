<script setup lang="ts">
// Un campo de monto que acepta `1.000.000` y lo muestra así al salir. Ver `utils/amount-input.ts`.
// Los demás atributos (`label`, `density`, `suffix`) pasan al `<v-text-field>`.
const amount = defineModel<number | null | undefined>({ required: true })
const { t } = useI18n()

const show = (value: number | null | undefined) => typeof value === 'number' ? formatNumber(value) : ''
const text = ref(show(amount.value))
const invalid = ref(false)

// Un cambio de afuera (limpiar los filtros, volver atrás) se muestra. El que
// hizo esta misma persona al escribir no: le movería el cursor.
watch(amount, (value) => {
  if ((parseAmountInput(text.value) ?? null) === (value ?? null)) return
  text.value = show(value)
  invalid.value = false
})

function onInput(value: string | null) {
  text.value = value ?? ''
  invalid.value = false
  const parsed = parseAmountInput(text.value)
  if (parsed !== undefined) amount.value = parsed
}

function onBlur() {
  const parsed = parseAmountInput(text.value)
  invalid.value = parsed === undefined
  if (parsed === undefined) amount.value = null
  else text.value = show(parsed)
}
</script>

<template>
  <v-text-field
    :model-value="text"
    type="text"
    inputmode="decimal"
    autocomplete="off"
    hide-details="auto"
    :error-messages="invalid ? t('filters.amountInvalid') : undefined"
    @update:model-value="onInput"
    @blur="onBlur"
  />
</template>
