<script setup lang="ts">
const { t } = useI18n()
const route = useRoute()
const localePath = useLocalePath()

useSeo({
  title: t('newsletter.unsubscribeTitle'),
  description: t('newsletter.unsubscribeDescription'),
  path: '/newsletter/unsubscribe',
  noindex: true,
})

// El enlace «Pasate al resumen semanal» llega acá. NO es una baja: la persona sigue suscripta.
const weekly = queryText(route.query.frequency) === 'weekly'

const { state, confirm } = useEmailLink(async (token) => {
  if (weekly) {
    const { data } = await $fetch<{ data: { changed: boolean } }>('/api/newsletter/frequency', {
      method: 'POST',
      query: { to: 'weekly' },
      body: { token },
    })
    return data.changed
  }
  const { data } = await $fetch<{ data: { unsubscribed: boolean } }>('/api/newsletter/unsubscribe', {
    method: 'POST',
    body: { token },
  })
  return data.unsubscribed
})

/** El cambio de frecuencia tiene su propio texto al pedir y al terminar. Lo demás es común. */
const copy = computed(() =>
  weekly && (state.value === 'confirm' || state.value === 'done') ? `newsletter.frequency.${state.value}` : `newsletter.unsubscribe.${state.value}`,
)
const action = computed(() => t(weekly ? 'newsletter.frequency.action' : 'newsletter.unsubscribe.action'))
const canConfirm = computed(() => state.value === 'confirm' || state.value === 'loading' || state.value === 'error')
</script>

<template>
  <div class="u-container unsub">
    <section class="panel unsub__card">
      <p class="u-eyebrow">
        {{ t('newsletter.eyebrow') }}
      </p>
      <div aria-live="polite">
        <h1>{{ t(`${copy}.title`) }}</h1>
        <p>{{ t(`${copy}.body`) }}</p>
      </div>
      <v-btn
        v-if="canConfirm"
        class="unsub__go"
        color="primary"
        :loading="state === 'loading'"
        @click="confirm"
      >
        {{ action }}
      </v-btn>
      <v-btn
        :to="localePath('/blog')"
        variant="outlined"
      >
        {{ t('newsletter.backToBlog') }}
      </v-btn>
    </section>
  </div>
</template>

<style scoped>
.unsub { display: grid; place-items: center; min-height: 60vh; padding-block: var(--s-8); }
.unsub__card { width: min(100%, 560px); padding: var(--s-6); }
.unsub__card h1 { margin: var(--s-2) 0 var(--s-3); font-family: var(--font-display); }
.unsub__go { margin: 0 var(--s-3) var(--s-3) 0; }
.unsub__card p { line-height: 1.6; color: var(--text-muted); }
</style>
