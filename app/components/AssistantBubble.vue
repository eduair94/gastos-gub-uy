<script setup lang="ts">
import { useDisplay } from 'vuetify'

/**
 * El asistente, a mano en todas las páginas: un botón abajo a la derecha que abre el chat.
 *
 * En una pantalla ancha es un panel que deja usar la página. En un teléfono, o al ampliar, es un diálogo
 * de pantalla completa. Las dos vistas muestran la misma conversación (`useAssistant`). El chat y Puter
 * se descargan la primera vez que alguien lo abre.
 */
const { t } = useI18n()
const { smAndDown } = useDisplay()
const { track } = useAnalytics()
const route = useRoute()
const getRouteBaseName = useRouteBaseName()

const open = ref(false)
const expanded = ref(false)
const button = useTemplateRef<{ $el: HTMLElement }>('button')
/** Su propia página ya muestra el chat. */
const onOwnPage = computed(() => getRouteBaseName(route) === 'asistente')
const full = computed({
  get: () => open.value && (expanded.value || smAndDown.value),
  set: (on) => { if (!on) close() },
})

/**
 * La pantalla completa es una entrada del historial, como en una app de mensajes: «Atrás» la cierra en
 * vez de sacar a la persona del sitio. La entrada conserva el estado de vue-router.
 */
const ENTRY = 'assistantFull'
let entry = false
watch(full, (on) => {
  if (on && !entry) {
    window.history.pushState({ ...window.history.state, [ENTRY]: true }, '')
    entry = true
  }
  else if (!on && entry) {
    entry = false
    // Si un enlace del chat ya cambió de página, la entrada quedó atrás y no se toca.
    if (window.history.state?.[ENTRY]) window.history.back()
  }
})
useEventListener('popstate', (event: PopStateEvent) => {
  if (!entry || event.state?.[ENTRY]) return
  entry = false
  if (smAndDown.value) close()
  else expanded.value = false
})

function show() {
  open.value = true
  track('assistant_open', { source: 'bubble' })
}
async function close() {
  open.value = false
  expanded.value = false
  await nextTick()
  button.value?.$el.focus({ preventScroll: true })
}

// En un teléfono el chat tapa la página: quien sigue un enlace quiere verla.
watch(() => route.fullPath, () => {
  if (onOwnPage.value || (open.value && full.value)) {
    open.value = false
    expanded.value = false
  }
})
</script>

<template>
  <div
    v-if="!onOwnPage"
    class="ask"
    data-nosnippet
  >
    <v-btn
      v-show="!open"
      ref="button"
      class="ask__button u-cta"
      height="48"
      aria-haspopup="dialog"
      :aria-label="t('assistant.open')"
      @click="show"
    >
      <v-icon size="22">
        mdi-creation
      </v-icon>
      <span class="ask__label">{{ t('assistant.ask') }}</span>
    </v-btn>

    <section
      v-if="open && !full"
      class="ask__panel"
      role="dialog"
      :aria-label="t('assistant.title')"
      @keydown.esc.stop="close"
    >
      <LazyAssistantChat
        variant="panel"
        @close="close"
        @toggle="expanded = true"
      />
    </section>
    <SiteDialog
      v-model="full"
      fullscreen
      :label="t('assistant.title')"
      :close-on-back="false"
    >
      <div class="ask__full">
        <LazyAssistantChat
          variant="full"
          :can-shrink="!smAndDown"
          @close="close"
          @toggle="expanded = false"
        />
      </div>
    </SiteDialog>
  </div>
</template>

<style scoped>
.ask {
  position: fixed;
  right: max(var(--s-4), env(safe-area-inset-right));
  bottom: calc(var(--s-4) + var(--notice-h, 0px) + env(safe-area-inset-bottom));
  z-index: 1000;
}

.ask__button {
  padding-inline: var(--s-4);
  border-radius: var(--r-full);
  box-shadow: var(--shadow-3);
}

.ask__label { margin-left: var(--s-2); }

.ask__panel {
  width: min(440px, calc(100vw - var(--s-5) * 2));
  height: min(720px, calc(100dvh - var(--header-h) - var(--s-8) - var(--notice-h, 0px)));
  overflow: hidden;
  border: 1px solid var(--rule-strong);
  border-radius: var(--r-lg);
  background: var(--surface);
  box-shadow: var(--shadow-3);
}

.ask__full {
  height: 100%;
  background: var(--surface);
}

@media (width <= 768px) {
  .ask__label { display: none; }

  .ask__button {
    width: 48px;
    min-width: 48px;
    padding: 0;
  }
}

@media print {
  .ask { display: none; }
}
</style>
