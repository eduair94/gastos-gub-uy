<script setup lang="ts">
definePageMeta({ middleware: 'guest' })

const { t } = useI18n()
const localePath = useLocalePath()
const route = useRoute()
const { registerEmail, loginGoogle, isAuthed } = useAuth()
const { track } = useAnalytics()

useSeo({ title: t('auth.registerTitle'), description: t('auth.subtitle'), path: '/registro', noindex: true })

const email = ref('')
const password = ref('')
const newsletterOptIn = ref(route.query.newsletter === '1')
const loading = ref(false)
const error = ref('')

// Preserve where the user was headed (e.g. the prefilled alert builder) across signup.
function redirectTarget(): string {
  return safeRedirect(route.query.redirect, localePath('/app'))
}

// La sesión se renovó sola (plugins/session.client.ts): no hay nada que escribir acá.
watch(isAuthed, async (authed) => {
  if (!authed || loading.value) return
  await preCreateRubroWatch()
  await navigateTo(redirectTarget())
})

// Carry the return path over to the login page so switching auth mode never drops it.
const loginTo = computed(() => ({
  path: localePath('/login'),
  query: route.query.redirect ? { redirect: route.query.redirect } : {},
}))

// Cold-email CTA: /registro?rubro=<sice code> arrives from the campaign, so the
// alert the email promised exists the moment the user lands. Best-effort — a
// failure here (free-tier cap, transient) must never block the signup itself.
async function preCreateRubroWatch() {
  const raw = route.query.rubro
  const label = route.query.rubroLabel
  const payload = buildRubroWatchPayload(
    typeof raw === 'string' ? raw : '',
    typeof label === 'string' ? label : undefined,
  )
  if (!payload) return
  try {
    await $fetch('/api/watches', { method: 'POST', body: payload })
    // The ROI signal for the cold-email campaign: fires only when the watch
    // this landing actually promised was created, not merely requested.
    track('alert_precreated_from_campaign', { rubro: raw })
  }
  catch {
    // Cap reached or transient — the user can still create it by hand.
  }
}

async function doRegister() {
  error.value = ''
  loading.value = true
  try {
    await registerEmail(email.value, password.value, newsletterOptIn.value)
    await preCreateRubroWatch()
    await navigateTo(redirectTarget())
  }
  catch (e) {
    track('sign_up_failed', { method: 'password', reason: authErrorCode(e) })
    error.value = authError(e, t)
  }
  finally {
    loading.value = false
  }
}

async function doGoogle() {
  error.value = ''
  loading.value = true
  try {
    await loginGoogle(newsletterOptIn.value, 'registration')
    await preCreateRubroWatch()
    await navigateTo(redirectTarget())
  }
  catch (e) {
    track('sign_up_failed', { method: 'google', reason: authErrorCode(e) })
    error.value = authError(e, t)
  }
  finally {
    loading.value = false
  }
}
</script>

<template>
  <div class="authwrap u-container">
    <div class="authcard panel">
      <h1 class="authcard__h">
        {{ t('auth.registerTitle') }}
      </h1>
      <p class="authcard__sub u-muted">
        {{ t('auth.subtitle') }}
      </p>

      <form
        class="authcard__form"
        @submit.prevent="doRegister"
      >
        <v-text-field
          v-model="email"
          :label="t('auth.email')"
          type="email"
          autocomplete="email"
        />
        <v-text-field
          v-model="password"
          :label="t('auth.password')"
          type="password"
          autocomplete="new-password"
        />
        <v-checkbox
          v-model="newsletterOptIn"
          :label="t('auth.newsletterOptIn')"
          hide-details
          class="authcard__newsletter"
        />

        <p
          v-if="error"
          class="authcard__err"
          role="alert"
        >
          {{ error }}
        </p>

        <v-btn
          color="primary"
          type="submit"
          :loading="loading"
          block
        >
          {{ t('auth.signUp') }}
        </v-btn>
      </form>

      <div class="authcard__or">
        <span>{{ t('auth.or') }}</span>
      </div>

      <v-btn
        variant="outlined"
        block
        prepend-icon="mdi-google"
        :disabled="loading"
        @click="doGoogle"
      >
        {{ t('auth.withGoogle') }}
      </v-btn>

      <div class="authcard__links">
        <span>{{ t('auth.haveAccount') }} <NuxtLink :to="loginTo">{{ t('auth.signInInstead') }}</NuxtLink></span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.authwrap { display: flex; justify-content: center; padding: var(--s-8) var(--s-4); }
.authcard { width: 100%; max-width: 420px; padding: var(--s-6); display: flex; flex-direction: column; gap: var(--s-3); }
.authcard__h { font-family: var(--font-display); font-weight: 800; font-size: var(--t-2xl); margin: 0; }
.authcard__sub { margin: 0 0 var(--s-2); font-size: var(--t-sm); }
.authcard__form { display: flex; flex-direction: column; gap: var(--s-3); }
.authcard__or { position: relative; text-align: center; margin: var(--s-2) 0; color: var(--text-muted); font-size: var(--t-xs); }
.authcard__or::before { content: ""; position: absolute; top: 50%; left: 0; right: 0; height: 1px; background: var(--rule); }
.authcard__or span { position: relative; background: var(--surface); padding: 0 var(--s-2); }
.authcard__links { display: flex; flex-direction: column; gap: var(--s-1); margin-top: var(--s-3); font-size: var(--t-sm); }
.authcard__links a { color: var(--celeste-deep); }
.authcard__err { color: var(--alerta); font-size: var(--t-sm); margin: 0; }
</style>
