<script setup lang="ts">
/**
 * Un informe diario.
 *
 * EL AVISO DE ARRIBA NO SE SACA: el texto lo escribe un modelo y ninguna persona lo revisa.
 * El HTML sale de `createMarkdown`, que descarta el HTML crudo y las imágenes.
 */
import { loadInforme } from '~/data/informes-diarios'
import { createMarkdown } from '~/utils/assistant/markdown'

const route = useRoute()
const { locale } = useI18n()
const localePath = useLocalePath()
const day = String(route.params.fecha)

const { data: informe } = await useAsyncData(`informe-${day}`, () => loadInforme(day))
if (!informe.value) throw createError({ statusCode: 404, statusMessage: 'Informe no encontrado', fatal: true })

const html = computed(() => createMarkdown('https://conlatuya.checkleaked.cc')(informe.value!.body))

const L = computed(() => locale.value === 'en'
  ? { kicker: 'Written by an AI model · no human review', title: `Spending report ${day}`, all: 'All reports' }
  : { kicker: 'Escrito por un modelo de IA · sin revisión humana', title: `Informe de gasto público ${day}`, all: 'Todos los informes' })

useSeo(() => ({
  title: L.value.title,
  description: informe.value!.titular.slice(0, 155),
  path: `/investigaciones/informes/${day}`,
  type: 'article',
  kicker: 'Investigaciones',
}))
</script>

<template>
  <div class="inv">
    <InvCover
      tone="celeste"
      :kicker="L.kicker"
      :title="L.title"
      :dek="informe!.titular"
    />
    <InvSection alt>
      <!-- eslint-disable vue/no-v-html -->
      <div
        class="inv-prose informe"
        lang="es"
        v-html="html"
      />
      <!-- eslint-enable vue/no-v-html -->
      <p>
        <NuxtLink :to="localePath('/investigaciones/informes')">
          {{ L.all }}
        </NuxtLink>
      </p>
    </InvSection>
  </div>
</template>

<style scoped lang="scss">
/* Las rutas de la API son largas y no tienen espacios. */
.informe {
  overflow-wrap: anywhere;
}
</style>
