<script setup lang="ts">
/**
 * El enlace de un aviso al dueño: cancelar un pedido de información o marcar qué contestó el
 * organismo. Muestra qué va a pasar y espera el botón.
 */
import type { OwnerActionResult, OwnerActionView } from '#shared/info-requests/views'

const { t } = useI18n()
const localePath = useLocalePath()

useSeo({ title: t('infoRequestAction.title'), description: t('infoRequestAction.title'), path: '/pedidos/accion', noindex: true })

const view = ref<OwnerActionView | null>(null)
const reading = ref(true)
const readFailed = ref(false)
const result = ref<OwnerActionResult | null>(null)

const { state, confirm, token } = useEmailLink(async (value) => {
  const { data } = await $fetch<{ data: OwnerActionResult }>('/api/info-requests/action', { method: 'POST', body: { token: value } })
  result.value = data
  return data.ok
})

async function read() {
  reading.value = true
  readFailed.value = false
  try {
    view.value = (await $fetch<{ data: OwnerActionView | null }>('/api/info-requests/action', { query: { token: token.value } })).data
  }
  catch {
    readFailed.value = true
  }
  reading.value = false
}

// `useEmailLink` recupera el token al montar y se registra antes que este gancho.
onMounted(() => token.value ? read() : (reading.value = false))

const status = computed(() => result.value?.status ?? view.value?.status ?? null)
const canConfirm = computed(() => !!view.value?.allowed && ['confirm', 'loading', 'error'].includes(state.value))
const message = computed(() => {
  if (reading.value) return t('infoRequestAction.loading')
  if (readFailed.value || state.value === 'error') return t('infoRequestAction.error')
  if (!view.value || !status.value) return t('infoRequestAction.invalid')
  if (state.value === 'done') return ''
  if (view.value.done) return t('infoRequestAction.already')
  if (state.value === 'invalid' || !view.value.allowed) return t('infoRequestAction.notPossible')
  return t(`infoRequestAction.action.${view.value.action}`, { authority: view.value.authorityName })
})
</script>

<template>
  <div class="authwrap u-container">
    <div class="authcard panel">
      <h1 class="authcard__h">
        {{ t('infoRequestAction.title') }}
      </h1>
      <div aria-live="polite">
        <p v-if="message">
          {{ message }}
        </p>
        <p
          v-if="status"
          class="u-muted"
        >
          {{ t('infoRequestAction.now', { status: t(`infoRequestAction.status.${status}`) }) }}
        </p>
      </div>
      <ul
        v-if="view"
        class="authcard__list u-muted"
      >
        <li
          v-for="p in view.purchases"
          :key="p.compraId"
        >
          {{ t('infoRequestAction.purchase', { id: p.compraId, organism: p.organism }) }}
        </li>
      </ul>
      <v-btn
        v-if="canConfirm"
        color="primary"
        :loading="state === 'loading'"
        @click="confirm"
      >
        {{ t('infoRequestAction.apply') }}
      </v-btn>
      <NuxtLink
        :to="localePath('/')"
        class="authcard__link"
      >
        {{ t('infoRequestAction.backHome') }}
      </NuxtLink>
    </div>
  </div>
</template>

<style scoped>
.authwrap { display: flex; justify-content: center; padding: var(--s-8) var(--s-4); }
.authcard { width: 100%; max-width: 460px; padding: var(--s-6); text-align: center; display: flex; flex-direction: column; gap: var(--s-3); }
.authcard__h { font-family: var(--font-display); font-weight: 800; font-size: var(--t-xl); margin: 0; }
.authcard p { margin: 0; }
.authcard__list { margin: 0; padding: 0; list-style: none; font-size: var(--t-sm); overflow-wrap: anywhere; }
.authcard__link { color: var(--celeste-deep); text-decoration: none; }
</style>
