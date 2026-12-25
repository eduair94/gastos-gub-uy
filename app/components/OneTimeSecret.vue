<script setup lang="ts">
/** Muestra una clave que el servidor no vuelve a entregar. Si el navegador no deja copiar, lo dice. */
const props = defineProps<{
  value: string
  title: string
  warning: string
}>()
const open = defineModel<boolean>({ required: true })
const emit = defineEmits<{ copied: [] }>()

const { t } = useI18n()
const { copied, copy } = useCopy()
const failed = ref(false)
watch(open, () => {
  failed.value = false
})

async function onCopy() {
  const ok = await copy(props.value)
  failed.value = !ok
  if (ok) emit('copied')
}
</script>

<template>
  <SiteDialog
    v-model="open"
    :label="title"
    max-width="520"
    persistent
  >
    <v-card>
      <v-card-title>{{ title }}</v-card-title>
      <v-card-text>
        <v-alert
          type="warning"
          variant="tonal"
          density="compact"
        >
          {{ warning }}
        </v-alert>
        <div class="secret">
          <code class="secret__value">{{ value }}</code>
          <v-btn
            size="small"
            variant="tonal"
            :color="copied ? 'success' : 'primary'"
            prepend-icon="mdi-content-copy"
            @click="onCopy"
          >
            {{ copied ? t('secret.copied') : t('secret.copy') }}
          </v-btn>
        </div>
        <p
          v-if="failed"
          class="secret__failed"
          role="alert"
        >
          {{ t('secret.copyFailed') }}
        </p>
      </v-card-text>
      <v-card-actions>
        <v-spacer />
        <v-btn
          color="primary"
          @click="open = false"
        >
          {{ t('secret.done') }}
        </v-btn>
      </v-card-actions>
    </v-card>
  </SiteDialog>
</template>

<style scoped>
.secret { display: flex; align-items: center; gap: var(--s-3); flex-wrap: wrap; margin-top: var(--s-3); }
/* Un clic elige la clave entera: es la salida cuando el portapapeles está bloqueado. */
.secret__value { flex: 1 1 260px; padding: var(--s-3); border: 1px solid var(--rule); border-radius: var(--r-md); background: var(--surface-sunken); font-family: var(--font-mono); font-size: var(--t-sm); word-break: break-all; user-select: all; }
.secret__failed { margin-top: var(--s-2); color: var(--alerta); font-size: var(--t-sm); }
</style>
