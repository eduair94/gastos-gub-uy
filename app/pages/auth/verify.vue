<script setup lang="ts">
const { t } = useI18n()
const localePath = useLocalePath()
const { isAuthed, refresh } = useAuth()

useSeo({ title: t('auth.verify.confirm.title'), description: t('auth.verify.confirm.body'), path: '/auth/verify', noindex: true })

const { state, confirm } = useEmailLink(async (token) => {
  const { data } = await $fetch<{ data: { verified: boolean } }>('/api/auth/verify-email/confirm', {
    method: 'POST',
    body: { token },
  })
  if (data.verified && isAuthed.value) await refresh()
  return data.verified
})
const canConfirm = computed(() => ['confirm', 'loading', 'error'].includes(state.value))
</script>

<template>
  <div class="u-container verify">
    <section class="panel verify__card">
      <div aria-live="polite">
        <h1>{{ t(`auth.verify.${state}.title`) }}</h1>
        <p>{{ t(`auth.verify.${state}.body`) }}</p>
      </div>
      <v-btn
        v-if="canConfirm"
        color="primary"
        :loading="state === 'loading'"
        @click="confirm"
      >
        {{ t('auth.verify.action') }}
      </v-btn>
      <v-btn
        v-else
        color="primary"
        :to="localePath('/app/alertas')"
      >
        {{ t('dashboard.myAlerts') }}
      </v-btn>
    </section>
  </div>
</template>

<style scoped>
.verify { display: grid; place-items: center; padding-block: var(--s-8); }
.verify__card { width: min(100%, 560px); padding: var(--s-6); }
.verify__card h1 { margin: 0 0 var(--s-3); font-family: var(--font-display); }
.verify__card p { margin: 0 0 var(--s-4); line-height: 1.6; color: var(--text-muted); }
</style>
