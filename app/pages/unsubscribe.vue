<script setup lang="ts">
const { t } = useI18n()
const localePath = useLocalePath()

useSeo({ title: t('unsub.title'), description: t('unsub.title'), path: '/unsubscribe', noindex: true })

const { track } = useAnalytics()
const { state, confirm } = useEmailLink(async (token) => {
  const res = await $fetch<{ success: boolean }>('/api/unsubscribe', { method: 'POST', body: { token } })
  return res.success
})

watch(state, (now) => {
  if (now === 'done') track('email_unsubscribe', { result: 'done' })
  else if (now === 'invalid' || now === 'error') track('email_unsubscribe', { result: 'error' })
})
onMounted(() => {
  if (state.value === 'invalid') track('email_unsubscribe', { result: 'missing_token' })
})
</script>

<template>
  <div class="authwrap u-container">
    <div class="authcard panel">
      <h1 class="authcard__h">
        {{ t('unsub.title') }}
      </h1>
      <div aria-live="polite">
        <p
          v-if="state === 'done'"
          class="authcard__ok"
        >
          {{ t('unsub.done') }}
        </p>
        <p
          v-else-if="state === 'invalid' || state === 'error'"
          class="authcard__err"
        >
          {{ t('unsub.error') }}
        </p>
        <p
          v-else
          class="u-muted"
        >
          {{ state === 'loading' ? t('unsub.processing') : t('unsub.confirm') }}
        </p>
      </div>
      <v-btn
        v-if="state === 'confirm' || state === 'loading' || state === 'error'"
        color="primary"
        :loading="state === 'loading'"
        @click="confirm"
      >
        {{ t('unsub.action') }}
      </v-btn>
      <NuxtLink
        :to="localePath('/')"
        class="authcard__link"
      >
        {{ t('unsub.backHome') }}
      </NuxtLink>
    </div>
  </div>
</template>

<style scoped>
.authwrap { display: flex; justify-content: center; padding: var(--s-8) var(--s-4); }
.authcard { width: 100%; max-width: 460px; padding: var(--s-6); text-align: center; display: flex; flex-direction: column; gap: var(--s-3); }
.authcard__h { font-family: var(--font-display); font-weight: 800; font-size: var(--t-xl); margin: 0; }
.authcard__ok { color: var(--verde); margin: 0; }
.authcard__err { color: var(--alerta); margin: 0; }
.authcard__link { color: var(--celeste-deep); text-decoration: none; }
</style>
