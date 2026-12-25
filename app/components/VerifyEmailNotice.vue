<script setup lang="ts">
/** Avisa que sin confirmar el correo no llega ningún aviso, y manda el enlace otra vez. */
const { t } = useI18n()
const { user, refresh, sendVerification } = useAuth()

const state = ref<'idle' | 'loading' | 'sent' | 'error'>('idle')
async function send() {
  state.value = 'loading'
  try {
    if (await sendVerification() === 'verified') await refresh()
    state.value = 'sent'
  }
  catch {
    state.value = 'error'
  }
}
const message = computed(() => t(`auth.verifyNotice.${state.value === 'loading' ? 'idle' : state.value}`, { email: user.value?.email ?? '' }))
</script>

<template>
  <div
    v-if="user && !user.emailVerified"
    class="verifynote"
  >
    <v-icon
      size="20"
      aria-hidden="true"
    >
      mdi-email-outline
    </v-icon>
    <p
      class="verifynote__text"
      aria-live="polite"
    >
      {{ message }}
    </p>
    <v-btn
      v-if="state !== 'sent'"
      size="small"
      variant="outlined"
      :loading="state === 'loading'"
      @click="send"
    >
      {{ t('auth.verifyNotice.action') }}
    </v-btn>
  </div>
</template>

<style scoped>
.verifynote {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s-2) var(--s-3);
  margin-block: var(--s-3);
  padding: var(--s-3) var(--s-4);
  border-radius: var(--r-md);
  background: color-mix(in srgb, var(--sol) 12%, transparent);
}
.verifynote__text { flex: 1 1 16rem; margin: 0; font-size: var(--t-sm); line-height: 1.5; }
</style>
