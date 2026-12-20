<script setup lang="ts">
// Las dos entradas del buzón del sitio bajo "¿Algo para mejorar?". Viven en el pie (sobre `--ink`) y en
// el menú móvil (sobre papel). Las dos abren el mismo formulario, con el tipo ya elegido.
import type { FeedbackKind } from '#shared/feedback/site-feedback'
import type { FeedbackSource } from '~/composables/useFeedbackDialog'

const props = withDefaults(defineProps<{ variant?: 'footer' | 'drawer' }>(), { variant: 'footer' })
const emit = defineEmits<{ (e: 'activate'): void }>()

const { t } = useI18n()
const feedback = useFeedbackDialog()
const headId = useId()

const source = computed<FeedbackSource>(() => (props.variant === 'drawer' ? 'drawer' : 'footer'))

function activate(kind: FeedbackKind) {
  feedback.open(kind, source.value)
  emit('activate')
}
</script>

<template>
  <section
    class="fbe"
    :class="`fbe--${variant}`"
    :aria-labelledby="headId"
  >
    <p
      :id="headId"
      class="fbe__head"
    >
      {{ t('feedback.heading') }}
    </p>
    <button
      type="button"
      class="fbe__btn"
      data-testid="feedback-suggest"
      @click="activate('suggestion')"
    >
      <v-icon
        size="18"
        aria-hidden="true"
      >
        mdi-lightbulb-on-outline
      </v-icon>
      {{ t('feedback.suggest') }}
    </button>
    <button
      type="button"
      class="fbe__btn"
      data-testid="feedback-bug"
      @click="activate('bug')"
    >
      <v-icon
        size="18"
        aria-hidden="true"
      >
        mdi-bug-outline
      </v-icon>
      {{ t('feedback.bug') }}
    </button>
  </section>
</template>

<style scoped>
.fbe {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
}

/* WCAG 2.2 SC 2.5.8: cada entrada es un control y necesita 24×24 de área. */
.fbe__btn {
  display: inline-flex;
  align-items: center;
  gap: var(--s-2);
  min-height: 26px;
  padding: 0;
  border: 0;
  background: transparent;
  font-family: var(--font-body);
  font-size: var(--t-sm);
  text-align: left;
  cursor: pointer;
  transition: color var(--dur) var(--ease);
}

.fbe__btn:hover {
  text-decoration: underline;
  text-underline-offset: 3px;
}

.fbe__btn:focus-visible {
  outline: 2px solid var(--focus);
  outline-offset: 3px;
  border-radius: var(--r-sm);
}

/* Pie: `--ink` es oscuro en los dos temas, así que todo sale de la escala ink (ver layouts/default.vue). */
.fbe--footer .fbe__head {
  margin: 0 0 var(--s-1);
  font-family: var(--font-mono);
  font-size: var(--t-xs);
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--ink-fg-faint);
}

.fbe--footer .fbe__btn { color: var(--ink-fg-dim); }
.fbe--footer .fbe__btn:hover { color: var(--ink-fg-strong); }

/* Menú móvil: mismo trato que los otros botones del cajón. */
.fbe--drawer {
  margin-bottom: var(--s-3);
  padding-bottom: var(--s-3);
  border-bottom: 1px solid var(--rule);
}

.fbe--drawer .fbe__head {
  margin: 0 0 var(--s-1);
  font-family: var(--font-mono);
  font-size: var(--t-xs);
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--text-muted);
}

.fbe--drawer .fbe__btn {
  min-height: 36px;
  padding: 0 var(--s-1);
  color: var(--celeste-deep);
}
</style>
