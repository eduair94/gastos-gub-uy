<script setup lang="ts">
// El buscador de una lista. Había cuatro copias del mismo campo, y dos salieron
// rotas: `/contactos` usaba estos nombres de clase sin sus estilos y `/products`
// no marcaba el foco. La página sólo fija el ancho, con una clase propia.
defineProps<{
  /** `id` del campo: une la etiqueta con el campo. */
  id: string
  placeholder: string
  /** Etiqueta para lectores de pantalla. Sin ella, «Buscar». */
  label?: string | undefined
}>()

const query = defineModel<string>({ required: true })
/** La página lo escucha si además de vaciar el campo tiene que registrar algo. */
const emit = defineEmits<{ clear: [] }>()
const { t } = useI18n()

function clear() {
  query.value = ''
  emit('clear')
}
</script>

<template>
  <form
    class="find u-fieldring"
    role="search"
    @submit.prevent
  >
    <label
      class="u-visually-hidden"
      :for="id"
    >{{ label || t('common.search') }}</label>
    <v-icon
      class="find__icon"
      size="20"
    >
      mdi-magnify
    </v-icon>
    <input
      :id="id"
      v-model="query"
      class="find__input"
      type="search"
      :placeholder="placeholder"
    >
    <button
      v-if="query"
      class="find__x"
      type="button"
      :aria-label="t('common.clear')"
      @click="clear"
    >
      <v-icon size="18">
        mdi-close
      </v-icon>
    </button>
  </form>
</template>

<style scoped>
.find {
  display: flex;
  align-items: center;
  gap: var(--s-2);
  flex: 1 1 auto;
  min-width: 0;
  max-width: 420px;
  padding: var(--s-1) var(--s-3);
  background: var(--surface);
  border: 1px solid var(--rule-strong);
  border-radius: var(--r-md);
}

.find__icon {
  color: var(--text-muted);
  flex: none;
}

.find__input {
  flex: 1 1 auto;
  min-width: 0;
  padding: var(--s-2) 0;
  border: 0;
  background: transparent;
  color: var(--text);
  font-family: var(--font-body);
  font-size: var(--t-sm);
}

.find__input::placeholder { color: var(--text-muted); }
.find__input::-webkit-search-cancel-button { display: none; }

.find__x {
  display: grid;
  place-items: center;
  flex: none;
  width: 24px;
  height: 24px;
  border: 0;
  border-radius: var(--r-sm);
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
}

.find__x:hover { color: var(--text); }
</style>
