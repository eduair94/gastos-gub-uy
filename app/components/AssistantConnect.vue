<script setup lang="ts">
import { PROVIDER_IDS, type ProviderId, PROVIDERS } from '~/utils/assistant/providers'

/**
 * Con qué se contesta. Dos caminos, y ninguno lo paga el sitio: la cuenta de Puter de quien pregunta, con
 * un botón, o su propia clave de un proveedor. La clave se queda en el navegador.
 */
const props = defineProps<{ /** Hay una pregunta esperando la conexión. */ waiting: boolean }>()

const { t } = useI18n()
const { engine, connectPuter, connectKey } = useAssistant()

const own = ref(false)
const by = ref<ProviderId>('gemini')
const key = ref('')
const keep = ref(true)
const card = useTemplateRef<HTMLElement>('card')
const button = useTemplateRef<{ $el: HTMLElement }>('button')
const provider = computed(() => PROVIDERS[by.value])
const choices = computed(() => PROVIDER_IDS.map(id => ({ value: id, title: t(`assistant.engine.${id}`), props: { subtitle: t(PROVIDERS[id].free ? 'assistant.connect.free' : 'assistant.connect.paid') } })))

// Quien ya preguntó ve qué falta y sigue con un Enter. La tarjeta puede estar fuera de la vista.
watch(() => props.waiting, async (on) => {
  if (!on) return
  await nextTick()
  button.value?.$el.focus({ preventScroll: true })
  card.value?.scrollIntoView({ block: 'nearest' })
})

function submit() {
  if (key.value.trim() && !engine.connecting) void connectKey(by.value, key.value.trim(), keep.value)
}
</script>

<template>
  <section
    ref="card"
    class="connect"
    :aria-label="t('assistant.connect.title')"
  >
    <p
      class="connect__title"
      role="status"
    >
      {{ t(waiting ? 'assistant.connect.waiting' : 'assistant.connect.title') }}
    </p>
    <template v-if="!own">
      <p class="connect__note">
        {{ t('assistant.connect.puterNote') }}
      </p>
      <div class="connect__actions">
        <v-btn
          ref="button"
          class="u-cta"
          size="small"
          :loading="engine.connecting === 'puter'"
          :disabled="engine.connecting === 'key'"
          data-testid="assistant-puter"
          @click="connectPuter"
        >
          {{ t('assistant.connect.puter') }}
        </v-btn>
        <v-btn
          variant="text"
          size="small"
          @click="own = true"
        >
          {{ t('assistant.connect.own') }}
        </v-btn>
      </div>
    </template>

    <form
      v-else
      class="connect__form"
      @submit.prevent="submit"
    >
      <v-select
        v-model="by"
        :items="choices"
        :label="t('assistant.connect.provider')"
        density="compact"
      />
      <v-text-field
        v-model="key"
        :label="t('assistant.connect.key', { name: provider.name })"
        type="password"
        name="assistant-key"
        autocomplete="off"
        spellcheck="false"
        density="compact"
        autofocus
      />
      <div class="connect__wide">
        <p class="connect__note">
          {{ t('assistant.connect.keyNote', { name: provider.name }) }}
          <a
            :href="provider.keys"
            target="_blank"
            rel="noopener"
          >{{ t('assistant.connect.getKey') }}</a>
        </p>
        <v-checkbox
          v-model="keep"
          :label="t('assistant.connect.keep')"
          density="compact"
          hide-details
        />
      </div>
      <div class="connect__actions connect__wide">
        <v-btn
          type="submit"
          class="u-cta"
          size="small"
          :disabled="!key.trim()"
          :loading="engine.connecting === 'key'"
        >
          {{ t('assistant.connect.submit') }}
        </v-btn>
        <v-btn
          variant="text"
          size="small"
          @click="own = false"
        >
          {{ t('assistant.back') }}
        </v-btn>
      </div>
    </form>
  </section>
</template>

<style scoped>
.connect {
  display: grid;
  gap: var(--s-1);
  padding: var(--s-3);
  border-radius: var(--r-lg);
  background: var(--surface-sunken);
}

.connect__title {
  margin: 0;
  font-size: var(--t-sm);
  font-weight: 600;
}

.connect__note {
  margin: 0;
  color: var(--text-muted);
  font-size: var(--t-sm);
  line-height: 1.45;
  text-wrap: pretty;
}

.connect__note a { color: var(--celeste-deep); }

.connect__form {
  display: grid;
  gap: var(--s-3);
  margin-top: var(--s-2);
}

.connect__actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s-2);
  margin-top: var(--s-1);
}

/* La casilla ya trae su propio aire. */
.connect__form .connect__actions { margin-top: calc(var(--s-2) * -1); }

/* Con el dedo, un botón chico se erra. */
@media (pointer: coarse) {
  .connect__actions .v-btn { min-height: 40px; }
}

@container (width >= 560px) {
  .connect__form { grid-template-columns: minmax(0, 2fr) minmax(0, 3fr); }
  .connect__wide { grid-column: 1 / -1; }
}
</style>
