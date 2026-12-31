<script setup lang="ts">
/** El archivo de informes diarios. Ver app/data/informes-diarios.ts. */
import { informeDays, loadInforme } from '~/data/informes-diarios'

const { locale } = useI18n()
const localePath = useLocalePath()

const { data: items } = await useAsyncData('informes-diarios', () =>
  Promise.all(informeDays.map(async day => ({ day, titular: (await loadInforme(day))!.titular }))))

const L = computed(() => locale.value === 'en'
  ? { title: 'Daily spending reports', dek: 'A daily review of public-spending news, checked against the procurement record. Written in Spanish by an AI model, without human review.' }
  : { title: 'Informes diarios de gasto público', dek: 'Las noticias de gasto público del día, cruzadas con el registro de compras. Los escribe un modelo de IA, sin revisión humana.' })

useSeo(() => ({
  title: L.value.title,
  description: L.value.dek.slice(0, 155),
  path: '/investigaciones/informes',
  kicker: 'Investigaciones',
}))
</script>

<template>
  <div class="inv">
    <InvCover
      tone="celeste"
      :title="L.title"
      :dek="L.dek"
    />
    <InvSection alt>
      <div class="inv-prose">
        <p
          v-for="item in items"
          :key="item.day"
        >
          <NuxtLink :to="localePath(`/investigaciones/informes/${item.day}`)">
            {{ item.day }}
          </NuxtLink>
          — {{ item.titular }}
        </p>
      </div>
    </InvSection>
  </div>
</template>
