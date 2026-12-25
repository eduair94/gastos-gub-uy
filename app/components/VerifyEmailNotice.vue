<script setup lang="ts">
/** Avisa que sin confirmar el correo no llega ningún aviso, y manda el enlace otra vez. */
const { t } = useI18n()
const { user, refresh, sendVerification, verificationSent } = useAuth()

const loading = ref(false)
const failed = ref(false)
async function send() {
  loading.value = true
  failed.value = false
  try {
    if (await sendVerification() === 'verified') await refresh()
  }
  catch {
    failed.value = true
  }
  finally {
    loading.value = false
  }
}
const message = computed(() => {
  const state = verificationSent.value ? 'sent' : failed.value ? 'error' : 'idle'
  return t(`auth.verifyNotice.${state}`, { email: user.value?.email ?? '' })
})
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
      v-if="!verificationSent"
      size="small"
      variant="outlined"
      :loading="loading"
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
