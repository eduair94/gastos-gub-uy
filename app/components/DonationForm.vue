<script setup lang="ts">
/**
 * El formulario de aportes de /apoyar: medio, monto y el botón que lleva a la página de pago.
 *
 * Un medio sin credenciales en el servidor no entra al formulario: muestra su enlace externo.
 * La persona vuelve del pago a `?aporte=<id>`. El estado sale del proveedor, nunca de la URL.
 */
import { DONATION_RULES, isDonationAmount, isDonationId, isDonationProvider } from '#shared/donations/donation'
import type { DonationCurrency, DonationProvider, DonationStatus } from '#shared/donations/donation'

interface Settled { status: DonationStatus, provider: DonationProvider, amount: number, currency: DonationCurrency }

const { t, locale } = useI18n()
const route = useRoute()
const { track } = useAnalytics()

const { data: options } = await useFetch<{ data: { providers: DonationProvider[] } }>('/api/donations/options')
const ready = computed(() => DONATION_CHANNELS.filter(c => options.value?.data.providers.includes(c.provider)))
const external = computed(() => DONATION_CHANNELS.filter(c => !ready.value.includes(c)))

// ── El aporte nuevo ─────────────────────────────────────────────────────────
const provider = ref<DonationProvider>(ready.value.find(c => c.provider === route.query.medio)?.provider ?? ready.value[0]?.provider ?? 'mercadopago')
const rule = computed(() => DONATION_RULES[provider.value])
const channel = computed(() => DONATION_CHANNELS.find(c => c.provider === provider.value)!)
const amount = ref<number | null | undefined>(rule.value.presets[1])
const valid = computed(() => isDonationAmount(provider.value, amount.value))
const money = (value: number) => formatMoney(value, rule.value.currency)

// La tarjeta del corazón cambia `medio` con la página ya abierta.
watch(() => route.query.medio, (medio) => {
  if (isDonationProvider(medio) && ready.value.some(c => c.provider === medio)) provider.value = medio
})
watch(provider, () => {
  amount.value = rule.value.presets[1]
  errorText.value = ''
})

const sending = ref(false)
const errorText = ref('')

async function give() {
  if (!valid.value || sending.value) return
  errorText.value = ''
  sending.value = true
  try {
    const { data } = await $fetch<{ data: { id: string, url: string } }>('/api/donations', {
      method: 'POST',
      body: { provider: provider.value, amount: amount.value, locale: locale.value },
    })
    track('donate_click', { provider: provider.value, location: 'page', currency: rule.value.currency, value: amount.value })
    window.location.assign(data.url)
  }
  catch (error) {
    const status = (error as { statusCode?: number }).statusCode
    errorText.value = t(status === 429 ? 'support.errorRate' : 'support.errorOpen', { name: channel.value.label })
    sending.value = false
  }
}

// ── La vuelta del pago ──────────────────────────────────────────────────────
const aporte = computed(() => isDonationId(route.query.aporte) ? route.query.aporte : null)
const outcome = ref<DonationStatus | 'checking' | 'failed' | null>(aporte.value ? 'checking' : null)
const settled = ref<Settled | null>(null)

const OUTCOME_TYPE = {
  checking: 'info', open: 'info', pending: 'info', paid: 'success', rejected: 'warning', refunded: 'info', failed: 'warning',
} as const

/** El aviso del proveedor puede tardar unos segundos más que la persona en volver. */
const TRIES = 4
const WAIT_MS = 4000
let left = false

async function confirm() {
  const id = aporte.value
  if (!id) return
  outcome.value = 'checking'
  const tries = route.query.cancelado ? 1 : TRIES
  for (let i = 1; i <= tries && !left; i++) {
    try {
      const { data } = await $fetch<{ data: Settled }>(`/api/donations/${id}/settle`, { method: 'POST' })
      settled.value = data
      if (data.status !== 'open' || i === tries) {
        outcome.value = data.status
        if (data.status === 'paid') trackPaid(id, data)
        return
      }
    }
    catch {
      if (i === tries) outcome.value = 'failed'
    }
    if (i < tries) await new Promise(resolve => setTimeout(resolve, WAIT_MS))
  }
}

/** Recargar la página no cuenta el mismo aporte otra vez. */
function trackPaid(id: string, { provider, currency, amount }: Settled) {
  const key = 'donation:tracked'
  try {
    if (sessionStorage.getItem(key) === id) return
    sessionStorage.setItem(key, id)
  }
  catch { /* sin almacenamiento se cuenta igual */ }
  track('donate_complete', { provider, currency, value: amount })
}

/** Volver atrás desde la página de pago muestra esta misma, con el botón todavía ocupado. */
function onPageShow(event: PageTransitionEvent) {
  if (event.persisted) sending.value = false
}

onMounted(() => {
  window.addEventListener('pageshow', onPageShow)
  void confirm()
})
onBeforeUnmount(() => {
  left = true
  window.removeEventListener('pageshow', onPageShow)
})
</script>

<template>
  <div class="df">
    <v-alert
      v-if="outcome"
      :type="OUTCOME_TYPE[outcome]"
      :title="t(`support.outcome.${outcome}.title`)"
      variant="tonal"
      role="status"
      data-testid="donation-outcome"
    >
      {{ t(`support.outcome.${outcome}.body`, {
        amount: settled ? formatMoney(settled.amount, settled.currency) : '',
      }) }}
      <div
        v-if="outcome === 'failed' || outcome === 'open'"
        class="df__again"
      >
        <v-btn
          size="small"
          variant="outlined"
          @click="confirm"
        >
          {{ t('support.checkAgain') }}
        </v-btn>
      </div>
    </v-alert>

    <form
      v-if="ready.length"
      class="df__form"
      @submit.prevent="give"
    >
      <v-btn-toggle
        v-if="ready.length > 1"
        v-model="provider"
        class="df__row"
        mandatory
        divided
        variant="outlined"
        color="primary"
        :aria-label="t('support.methodLabel')"
      >
        <v-btn
          v-for="c in ready"
          :key="c.provider"
          :value="c.provider"
          class="df__method"
        >
          <span class="df__name">{{ c.label }}</span>
          <span class="df__currency">{{ t(c.currencyKey) }}</span>
        </v-btn>
      </v-btn-toggle>

      <v-btn-toggle
        :model-value="amount"
        class="df__row"
        mandatory
        divided
        variant="outlined"
        color="primary"
        :aria-label="t('support.amountsLabel')"
        @update:model-value="(value: number) => amount = value"
      >
        <v-btn
          v-for="preset in rule.presets"
          :key="preset"
          :value="preset"
          class="df__preset"
        >
          {{ money(preset) }}
        </v-btn>
      </v-btn-toggle>

      <AmountField
        v-model="amount"
        :label="t('support.amountLabel')"
        :placeholder="t('support.amountExample', { amount: rule.presets[1] })"
        :prefix="rule.currency === 'USD' ? 'US$' : '$'"
        :hint="t('support.amountHint', { min: money(rule.min), max: money(rule.max) })"
        :error="!valid"
        persistent-hint
      />

      <v-btn
        type="submit"
        color="primary"
        size="large"
        block
        :loading="sending"
        :disabled="!valid"
        data-testid="donation-submit"
      >
        {{ valid
          ? t('support.giveAmount', { amount: money(amount!), name: channel.label })
          : t('donation.donateWith', { name: channel.label }) }}
      </v-btn>

      <p class="df__note">
        {{ t('support.payNote', { name: channel.label }) }}
      </p>

      <v-alert
        v-if="errorText"
        type="error"
        variant="tonal"
        density="compact"
        role="alert"
      >
        {{ errorText }}
      </v-alert>
    </form>

    <ul
      v-if="external.length"
      class="df__links"
    >
      <li
        v-for="c in external"
        :key="c.provider"
      >
        <a
          class="u-cta df__link"
          :href="c.link.url"
          target="_blank"
          rel="noopener external"
          @click="track('donate_click', { provider: c.link.provider, location: 'page' })"
        >
          <v-icon size="20">{{ c.icon }}</v-icon>
          <span class="df__name">{{ c.link.label }}</span>
          <span class="df__currency">{{ t(c.link.noteKey) }}</span>
        </a>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.df,
.df__form {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--s-4);
}

.df__row {
  display: flex;
  width: 100%;
}

/* Botones iguales: el ancho no depende del texto, y a 360 px entran los cuatro montos. */
.df__row :deep(.v-btn) {
  flex: 1 1 0;
  min-width: 0;
  padding-inline: var(--s-1);
}

.df__method :deep(.v-btn__content) {
  display: grid;
  line-height: 1.3;
}

.df__preset { font-family: var(--font-mono); font-variant-numeric: tabular-nums; }

.df__name { font-weight: 700; }

.df__currency {
  font-size: var(--t-xs);
  font-weight: 400;
}

.df__note {
  margin: 0;
  color: var(--text-muted);
  font-size: var(--t-sm);
  line-height: 1.5;
}

.df__again { margin-top: var(--s-3); }

.df__links {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--s-3);
  margin: 0;
  padding: 0;
  list-style: none;
}

.df__link {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
  column-gap: var(--s-3);
  min-height: 64px;
  padding: var(--s-3) var(--s-4);
  border-radius: var(--r-md);
}

.df__link .v-icon { grid-row: span 2; }
</style>
