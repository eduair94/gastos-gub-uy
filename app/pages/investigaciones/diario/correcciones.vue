<script setup lang="ts">
/** Las notas diarias retiradas. No se indexa: buscar a una empresa no tiene que llevar a nuestro error. */
const { t, locale } = useI18n()
const localePath = useLocalePath()

const { data: res, error } = await useFetch('/api/investigaciones/diario/correcciones')
throwDetailFetchError(error.value, !!res.value?.data, t('dailyNote.correctionsTitle'))
const corrections = computed(() => res.value!.data)

const dates = computed(() => new Intl.DateTimeFormat(locale.value === 'en' ? 'en-GB' : 'es-UY', { dateStyle: 'medium', timeZone: 'UTC' }))

useSeo(() => ({
  title: t('dailyNote.correctionsTitle'),
  description: t('dailyNote.correctionsDek'),
  path: '/investigaciones/diario/correcciones',
  noindex: true,
  kicker: 'Investigaciones',
}))
</script>

<template>
  <div class="inv">
    <InvCover
      tone="celeste"
      :title="t('dailyNote.correctionsTitle')"
      :dek="t('dailyNote.correctionsDek')"
      :fields="[{ label: t('inv.file.alcance'), value: t('dailyNote.correctionsScope', { n: corrections.total }, corrections.total) }]"
    />
    <InvSection
      v-for="(group, i) in corrections.groups"
      :key="group.reason"
      :alt="i % 2 === 0"
      :title="t(`dailyNote.reasonTitle.${group.reason}`)"
    >
      <div class="inv-prose">
        <p>{{ t(`dailyNote.reason.${group.reason}`) }}</p>
      </div>
      <ul class="corr">
        <li
          v-for="item in group.items"
          :key="item.slug"
        >
          <NuxtLink :to="localePath(`/investigaciones/diario/${item.slug}`)">
            {{ dates.format(new Date(`${item.dayKey}T00:00:00Z`)) }}
          </NuxtLink>
          <span>{{ item.subject }}</span>
        </li>
      </ul>
    </InvSection>
  </div>
</template>

<style scoped lang="scss">
.corr {
  list-style: none;
  margin: var(--s-5) 0 0;
  padding: 0;
}

.corr li {
  display: grid;
  grid-template-columns: 7.5rem minmax(0, 1fr);
  gap: var(--s-4);
  padding: var(--s-2) 0;
  border-bottom: 1px solid var(--rule);
}

.corr a {
  font-variant-numeric: tabular-nums;
}

.corr span {
  overflow-wrap: anywhere;
}
</style>
