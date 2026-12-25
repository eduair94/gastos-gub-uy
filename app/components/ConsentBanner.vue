<script setup lang="ts">
// Cookie notice. Shown once, on the first visit, until the reader decides.
// Refusing is exactly as easy as accepting — a "reject" hidden behind a
// settings screen is not consent, and the site works identically either way.
//
// The state machine (and what each choice actually does to GA) lives in
// composables/useConsent.ts; this component only presents the choice.
const { t } = useI18n()
const localePath = useLocalePath()
const { showBanner, accept, reject } = useConsent()

// El HTML del servidor trae el aviso siempre, y el primer render del navegador tiene que coincidir.
// A quien ya decidió se lo oculta el script de `utils/consent-boot.ts` antes del primer pintado.
const mounted = ref(false)
const visible = computed(() => !mounted.value || showBanner.value)
onMounted(() => {
  window.__consentLive = true
  mounted.value = true
})
// `/cookies` puede volver a pedir la decisión.
watch(showBanner, (show) => {
  if (show) document.documentElement.classList.remove('consent-known')
})

// El aviso flota sobre el final de la ventana. Publica su alto en `--notice-h`:
// con eso el pie y el foco del teclado no quedan debajo.
const banner = useTemplateRef<HTMLElement>('banner')
const { height } = useElementSize(banner, undefined, { box: 'border-box' })
watch(height, (value) => {
  document.documentElement.style.setProperty('--notice-h', `${Math.ceil(value)}px`)
})
</script>

<template>
  <Transition name="consent">
    <div
      v-if="visible"
      ref="banner"
      class="consent"
      role="region"
      data-nosnippet
      :aria-label="t('consent.aria')"
    >
      <div class="consent__inner u-container">
        <p class="consent__text">
          {{ t('consent.text') }}
          <NuxtLink
            class="consent__link"
            :to="localePath('/cookies')"
          >
            {{ t('consent.more') }}
          </NuxtLink>
        </p>
        <div class="consent__actions">
          <button
            type="button"
            class="consent__btn consent__btn--ghost"
            data-consent="denied"
            @click="reject"
          >
            {{ t('consent.reject') }}
          </button>
          <button
            type="button"
            class="consent__btn consent__btn--solid"
            data-consent="granted"
            @click="accept"
          >
            {{ t('consent.accept') }}
          </button>
        </div>
      </div>
    </div>
  </Transition>
</template>

<style scoped lang="scss">
:global(.consent-known .consent) { display: none; }

.consent {
  position: fixed;
  inset: auto 0 0 0;
  // Above the floating donation card, below Vuetify overlays (2400+).
  z-index: 2000;
  background: var(--surface);
  border-top: 1px solid var(--rule);
  box-shadow: 0 -8px 24px rgb(15 34 51 / 12%);
  padding: var(--s-3) 0 calc(var(--s-3) + env(safe-area-inset-bottom));
}

.consent__inner {
  display: flex;
  align-items: center;
  gap: var(--s-4);
  flex-wrap: wrap;
}

.consent__text {
  flex: 1 1 22rem;
  margin: 0;
  font-size: var(--t-sm);
  color: var(--text);
  line-height: 1.5;
}

.consent__link {
  color: var(--celeste-deep);
  text-decoration: underline;
  white-space: nowrap;
}

.consent__actions {
  display: flex;
  gap: var(--s-2);
  flex: 0 0 auto;
  margin-left: auto;
}

.consent__btn {
  font-family: var(--font-mono);
  font-size: var(--t-xs);
  letter-spacing: 0.02em;
  padding: var(--s-2) var(--s-4);
  border-radius: var(--r-sm);
  border: 1px solid var(--rule);
  cursor: pointer;
  background: transparent;
  color: var(--text);
  transition: background-color 0.15s ease, border-color 0.15s ease;

  &:hover { border-color: var(--celeste); }
  &:focus-visible { outline: 2px solid var(--celeste); outline-offset: 2px; }
}

.consent__btn--solid {
  background: var(--ink);
  border-color: var(--ink);
  color: var(--paper);

  // The hover fill flips light in the dark theme: the label flips with it.
  &:hover { background: var(--cta-fill); border-color: var(--cta-fill); color: var(--cta-fg); }
}

.consent-enter-active,
.consent-leave-active { transition: transform 0.25s ease, opacity 0.25s ease; }

.consent-enter-from,
.consent-leave-to { transform: translateY(100%); opacity: 0; }

@media (prefers-reduced-motion: reduce) {
  .consent-enter-active,
  .consent-leave-active { transition: none; }
}

@media (width <= 620px) {
  .consent__actions { margin-left: 0; width: 100%; }
  .consent__btn { flex: 1; }
}

/* Letra al doble en el navegador, o un teléfono de menos de 352 px (DESIGN.md, «Large text»). */
@media (max-width: 22rem) {
  .consent__text { min-width: 0; }
  .consent__link { white-space: normal; }
  .consent__actions { flex-wrap: wrap; }
}
</style>
