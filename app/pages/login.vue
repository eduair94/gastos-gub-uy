<script setup lang="ts">
definePageMeta({ middleware: 'guest' })

const { t } = useI18n()
const localePath = useLocalePath()
const route = useRoute()
const { loginEmail, loginGoogle, sendMagicLink, isAuthed } = useAuth()
const { track } = useAnalytics()

useSeo({ title: t('auth.loginTitle'), description: t('auth.subtitle'), path: '/login', noindex: true })

const email = ref('')
const password = ref('')
const newsletterOptIn = ref(route.query.newsletter === '1')
const loading = ref(false)
const error = ref('')
const magicSent = ref(false)
const magicLoading = ref(false)
/** La dirección a la que salió el enlace, no la que se escribe después en el campo. */
const magicEmail = ref('')

function redirectTarget(): string {
  return safeRedirect(route.query.redirect, localePath('/app'))
}

// La sesión se renovó sola (plugins/session.client.ts): no hay nada que escribir acá.
watch(isAuthed, (authed) => {
  if (authed && !loading.value) navigateTo(redirectTarget())
})

// Carry the return path over to the register page so switching auth mode never drops it.
const registerTo = computed(() => ({
  path: localePath('/registro'),
  query: route.query.redirect ? { redirect: route.query.redirect } : {},
}))

async function doLogin() {
  error.value = ''
  loading.value = true
  try {
    await loginEmail(email.value, password.value, newsletterOptIn.value)
    await navigateTo(redirectTarget())
  }
  catch (e) {
    track('login_failed', { method: 'password', reason: authErrorCode(e) })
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
    await loginGoogle(newsletterOptIn.value, 'login')
    await navigateTo(redirectTarget())
  }
  catch (e) {
    track('login_failed', { method: 'google', reason: authErrorCode(e) })
    error.value = authError(e, t)
  }
  finally {
    loading.value = false
  }
}

async function doMagic() {
  error.value = ''
  if (!email.value) {
    error.value = t('auth.errors.email')
    return
  }
  magicLoading.value = true
  try {
    await sendMagicLink(email.value, newsletterOptIn.value, redirectTarget())
    magicEmail.value = email.value
    magicSent.value = true
    track('magic_link_request')
  }
  catch (e) {
    magicSent.value = false
    track('login_failed', { method: 'magic_link', reason: authErrorCode(e) })
    error.value = authError(e, t)
  }
  finally {
    magicLoading.value = false
  }
}
</script>

<template>
  <div class="authwrap u-container">
    <div class="authcard panel">
      <h1 class="authcard__h">
        {{ t('auth.loginTitle') }}
      </h1>
      <p class="authcard__sub u-muted">
        {{ t('auth.subtitle') }}
      </p>

      <form
        class="authcard__form"
        @submit.prevent="doLogin"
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
          autocomplete="current-password"
        />
        <div>
          <v-checkbox
            v-model="newsletterOptIn"
            :label="t('auth.newsletterOptIn')"
            hide-details
            class="authcard__newsletter"
          />
          <p class="authcard__newsletterhint">
            {{ t('auth.newsletterLoginHint') }}
          </p>
        </div>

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
          {{ t('auth.signIn') }}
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
      <v-btn
        variant="text"
        block
        prepend-icon="mdi-email-outline"
        :loading="magicLoading"
        :disabled="loading"
        @click="doMagic"
      >
        {{ magicSent ? t('auth.magicResend') : t('auth.magicLink') }}
      </v-btn>
      <!-- El aviso va pegado al botón. Arriba de la tarjeta quedaba fuera de la vista y la
           persona volvía a pedir el enlace. -->
      <p
        v-if="magicSent"
        class="authcard__ok"
        role="status"
      >
        {{ t('auth.magicSent', { email: magicEmail }) }}
      </p>

      <div class="authcard__links">
        <NuxtLink :to="localePath('/recuperar')">
          {{ t('auth.forgotPassword') }}
        </NuxtLink>
        <span>{{ t('auth.noAccount') }} <NuxtLink :to="registerTo">{{ t('auth.createOne') }}</NuxtLink></span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.authwrap {
  display: flex;
  justify-content: center;
  padding: var(--s-8) var(--s-4);
}

.authcard {
  width: 100%;
  max-width: 420px;
  padding: var(--s-6);
  display: flex;
  flex-direction: column;
  gap: var(--s-3);
}

.authcard__h {
  font-family: var(--font-display);
  font-weight: 800;
  font-size: var(--t-2xl);
  margin: 0;
}

.authcard__sub { margin: 0 0 var(--s-2); font-size: var(--t-sm); }

.authcard__form {
  display: flex;
  flex-direction: column;
  gap: var(--s-3);
}

.authcard__or {
  position: relative;
  text-align: center;
  margin: var(--s-2) 0;
  color: var(--text-muted);
  font-size: var(--t-xs);
}

.authcard__or::before {
  content: "";
  position: absolute;
  top: 50%;
  left: 0;
  right: 0;
  height: 1px;
  background: var(--rule);
}

.authcard__or span {
  position: relative;
  background: var(--surface);
  padding: 0 var(--s-2);
}

.authcard__links {
  display: flex;
  flex-direction: column;
  gap: var(--s-1);
  margin-top: var(--s-3);
  font-size: var(--t-sm);
}

.authcard__links a { color: var(--celeste-deep); }
.authcard__err { color: var(--alerta); font-size: var(--t-sm); margin: 0; }
.authcard__ok { color: var(--verde); font-size: var(--t-sm); margin: 0; }
.authcard__newsletterhint { margin: 0 var(--s-3); color: var(--text-muted); font-size: var(--t-xs); line-height: 1.45; }
</style>
