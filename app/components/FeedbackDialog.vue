<script setup lang="ts">
/**
 * El buzón del sitio: una sugerencia o un error DEL SITIO, en un solo formulario.
 *
 * Lo abre useFeedbackDialog().open() desde el pie, el menú móvil, la página de error o un enlace
 * `#sugerencia` / `#reportar-error`. El layout lo monta en la primera apertura (LazyFeedbackDialog).
 *
 * Un dato mal cargado en una compra NO es un error del sitio: lo corrige el organismo que lo cargó.
 * Con el tipo "error" a la vista, el formulario enlaza la guía /analytics/como-reportar.
 *
 * Validación: shared/feedback/site-feedback.ts, el mismo módulo que usa el servidor.
 */
import { useTheme } from 'vuetify'
import {
  EMAIL_MAX,
  MESSAGE_MAX,
  MESSAGE_MIN,
  sanitizeFeedback,
  type FeedbackKind,
  type FeedbackTech,
} from '#shared/feedback/site-feedback'

const { t, locale } = useI18n()
const localePath = useLocalePath()
const route = useRoute()
const theme = useTheme()
const { track } = useAnalytics()
const { user } = useAuth()
const feedback = useFeedbackDialog()

const open = computed({
  get: () => feedback.state.value.open,
  set: (value: boolean) => { if (!value) feedback.close() },
})

const uid = useId()
const titleId = `${uid}-title`
const kindOptions = [
  { value: 'suggestion', icon: 'mdi-lightbulb-on-outline' },
  { value: 'bug', icon: 'mdi-bug-outline' },
] as const

const kind = ref<FeedbackKind>(feedback.state.value.kind)
const message = ref('')
const email = ref(user.value?.email ?? '')
const includeTech = ref(true)
const website = ref('')
const sending = ref(false)
const ticketId = ref('')
const sentEmail = ref('')
const errorField = ref<'message' | 'email' | null>(null)
const errorText = ref('')
const thanks = ref<HTMLElement | null>(null)

// Cada apertura toma el tipo de la entrada que la pidió. Lo escrito y no enviado se queda.
watch(() => feedback.state.value.openedAt, () => {
  kind.value = feedback.state.value.kind
  if (ticketId.value) reset()
})
// Con sesión iniciada el correo viene cargado, y se puede cambiar o borrar.
watch(() => user.value?.email, (value) => {
  if (value && !email.value) email.value = value
})

const messageError = computed(() => {
  if (errorField.value !== 'message') return []
  return [message.value.trim().length > MESSAGE_MAX
    ? t('feedback.errors.messageLong', { max: MESSAGE_MAX })
    : t('feedback.errors.messageShort', { min: MESSAGE_MIN })]
})
const emailError = computed(() => (errorField.value === 'email' ? [t('feedback.errors.email')] : []))

function collectTech(): FeedbackTech {
  return {
    viewport: `${window.innerWidth}x${window.innerHeight}`,
    screen: `${window.screen?.width ?? 0}x${window.screen?.height ?? 0}`,
    language: navigator.language || null,
    theme: theme.global.current.value.dark ? 'dark' : 'light',
  }
}

async function send() {
  errorText.value = ''
  const payload = {
    kind: kind.value,
    message: message.value,
    email: email.value.trim(),
    // route.path no lleva `?` ni `#`; el servidor lo vuelve a cortar igual.
    path: route.path,
    locale: locale.value,
    includeTech: kind.value === 'bug' && includeTech.value,
  }
  const check = sanitizeFeedback(payload)
  if ('error' in check) {
    errorField.value = check.error === 'email' ? 'email' : 'message'
    return
  }
  errorField.value = null
  sending.value = true
  try {
    const res = await $fetch<{ success: boolean, data: { ticketId: string } }>('/api/site-feedback', {
      method: 'POST',
      body: {
        ...payload,
        tech: payload.includeTech ? collectTech() : undefined,
        fillMs: Date.now() - feedback.state.value.openedAt,
        website: website.value,
      },
    })
    ticketId.value = res.data.ticketId
    sentEmail.value = check.record.email ?? ''
    message.value = ''
    track('feedback_sent', { kind: kind.value, has_email: Boolean(sentEmail.value) })
    await nextTick()
    thanks.value?.focus()
  }
  catch (err) {
    const status = (err as { statusCode?: number })?.statusCode
    errorText.value = status === 429 ? t('feedback.errors.rate') : t('feedback.errors.generic')
  }
  finally {
    sending.value = false
  }
}

function reset() {
  ticketId.value = ''
  sentEmail.value = ''
  errorText.value = ''
  errorField.value = null
}

function onClosed() {
  if (ticketId.value) reset()
  feedback.restoreFocus()
}
</script>

<template>
  <v-dialog
    v-model="open"
    max-width="560"
    scrollable
    :aria-labelledby="titleId"
    @after-leave="onClosed"
  >
    <div
      class="fbd"
      data-testid="feedback-dialog"
    >
      <header class="fbd__head">
        <h2
          :id="titleId"
          class="fbd__title"
        >
          {{ t('feedback.heading') }}
        </h2>
        <button
          class="fbd__x"
          type="button"
          :aria-label="t('feedback.close')"
          @click="open = false"
        >
          <v-icon
            size="22"
            aria-hidden="true"
          >
            mdi-close
          </v-icon>
        </button>
      </header>

      <div
        v-if="ticketId"
        class="fbd__body fbd__done"
      >
        <p
          ref="thanks"
          class="fbd__thanks"
          tabindex="-1"
        >
          <v-icon
            size="22"
            class="fbd__ok"
            aria-hidden="true"
          >
            mdi-check-circle-outline
          </v-icon>
          {{ t('feedback.sentTitle') }}
        </p>
        <p class="fbd__text">
          {{ t('feedback.sentTicket') }}
          <strong class="u-mono">{{ ticketId }}</strong>
        </p>
        <p class="fbd__text">
          {{ sentEmail ? t('feedback.sentReply', { email: sentEmail }) : t('feedback.sentNoReply') }}
        </p>
        <div class="fbd__actions">
          <v-btn
            color="primary"
            @click="open = false"
          >
            {{ t('feedback.close') }}
          </v-btn>
          <v-btn
            variant="text"
            color="primary"
            @click="reset"
          >
            {{ t('feedback.another') }}
          </v-btn>
        </div>
      </div>

      <form
        v-else
        class="fbd__body fbd__form"
        novalidate
        @submit.prevent="send"
      >
        <p class="fbd__text">
          {{ t('feedback.intro') }}
        </p>

        <v-radio-group
          v-model="kind"
          :label="t('feedback.kindLegend')"
          color="primary"
          inline
          hide-details
          class="fbd__kinds"
        >
          <v-radio
            v-for="option in kindOptions"
            :key="option.value"
            :value="option.value"
          >
            <template #label>
              <v-icon
                size="18"
                class="fbd__kindicon"
                aria-hidden="true"
              >
                {{ option.icon }}
              </v-icon>
              {{ t(`feedback.kinds.${option.value}`) }}
            </template>
          </v-radio>
        </v-radio-group>

        <p
          v-if="kind === 'bug'"
          class="fbd__note"
        >
          {{ t('feedback.dataNote') }}
          <NuxtLink
            :to="localePath('/analytics/como-reportar')"
            class="fbd__link"
            @click="open = false"
          >
            {{ t('feedback.dataNoteLink') }}
          </NuxtLink>
        </p>

        <v-textarea
          v-model="message"
          :label="t(`feedback.messageLabel.${kind}`)"
          :placeholder="t(`feedback.messagePlaceholder.${kind}`)"
          :counter="MESSAGE_MAX"
          :maxlength="MESSAGE_MAX"
          :error-messages="messageError"
          variant="outlined"
          rows="4"
          auto-grow
          persistent-placeholder
          hide-details="auto"
          data-testid="feedback-message"
          @update:model-value="errorField === 'message' && (errorField = null)"
        />

        <v-text-field
          v-model="email"
          :label="t('feedback.emailLabel')"
          :hint="t('feedback.emailHint')"
          :error-messages="emailError"
          :maxlength="EMAIL_MAX"
          type="email"
          inputmode="email"
          autocomplete="email"
          persistent-hint
          data-testid="feedback-email"
          @update:model-value="errorField === 'email' && (errorField = null)"
        />

        <v-checkbox
          v-if="kind === 'bug'"
          v-model="includeTech"
          color="primary"
          hide-details
          class="fbd__tech"
        >
          <template #label>
            <span>
              <strong>{{ t('feedback.techLabel') }}</strong>
              <span class="fbd__techhint">{{ t('feedback.techHint') }}</span>
            </span>
          </template>
        </v-checkbox>

        <!-- Trampa: fuera de pantalla, sin tabulación. Una persona nunca la llena. -->
        <div
          class="fbd__trap"
          aria-hidden="true"
        >
          <label>
            Website
            <input
              v-model="website"
              type="text"
              name="website"
              tabindex="-1"
              autocomplete="off"
            >
          </label>
        </div>

        <p
          class="fbd__error"
          role="alert"
          aria-live="assertive"
        >
          {{ errorText }}
        </p>

        <div class="fbd__actions">
          <v-btn
            type="submit"
            color="primary"
            :loading="sending"
            :disabled="sending"
            data-testid="feedback-send"
          >
            {{ t('feedback.send') }}
          </v-btn>
          <v-btn
            variant="text"
            color="primary"
            :disabled="sending"
            @click="open = false"
          >
            {{ t('feedback.cancel') }}
          </v-btn>
        </div>
      </form>
    </div>
  </v-dialog>
</template>

<style scoped>
.fbd {
  background: var(--surface);
  border: 1px solid var(--rule);
  border-radius: var(--r-lg);
  overflow: auto;
}

.fbd__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--s-3);
  padding: var(--s-5) var(--s-5) var(--s-3);
  border-bottom: 1px solid var(--rule);
}

.fbd__title {
  margin: 0;
  font-size: var(--t-lg);
  line-height: 1.25;
}

.fbd__x {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  flex: none;
  border: 0;
  border-radius: var(--r-md);
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
}

.fbd__x:hover { color: var(--text); background: var(--surface-sunken); }
.fbd__x:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }

.fbd__body {
  display: grid;
  gap: var(--s-4);
  padding: var(--s-4) var(--s-5) var(--s-5);
}

.fbd__text {
  margin: 0;
  font-size: var(--t-sm);
  line-height: 1.55;
  color: var(--text-muted);
}

.fbd__kinds :deep(.v-label) { font-weight: 600; }
.fbd__kindicon { margin-inline-end: var(--s-1); }

.fbd__note {
  margin: 0;
  padding: var(--s-3);
  border: 1px solid var(--rule);
  border-radius: var(--r-md);
  background: var(--surface-sunken);
  font-size: var(--t-sm);
  line-height: 1.5;
}

.fbd__link { color: var(--celeste-deep); }

.fbd__techhint {
  display: block;
  margin-top: 2px;
  font-size: var(--t-xs);
  line-height: 1.45;
  color: var(--text-muted);
}

.fbd__trap {
  position: absolute;
  left: -10000px;
  width: 1px;
  height: 1px;
  overflow: hidden;
}

.fbd__error {
  margin: 0;
  font-size: var(--t-sm);
  color: var(--alerta);
}

.fbd__error:empty { display: none; }

.fbd__actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s-2);
}

.fbd__thanks {
  display: flex;
  align-items: center;
  gap: var(--s-2);
  margin: 0;
  font-size: var(--t-md);
  font-weight: 700;
}

.fbd__thanks:focus-visible { outline: 2px solid var(--focus); outline-offset: 4px; }
.fbd__ok { color: var(--verde); }
</style>
