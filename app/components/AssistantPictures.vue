<script setup lang="ts">
import type { ChatImage } from '~/utils/assistant/chats'

/** Las imágenes de una pregunta ya hecha. Los bytes se traen aparte: de este navegador o de la cuenta. */
const props = defineProps<{ images: ChatImage[] }>()
const { t } = useI18n()
const { image: read } = useAssistant()

/** `null`: nadie la tiene ya. */
const data = reactive<Record<string, string | null>>({})
const enlarged = ref('')
const isOpen = computed({ get: () => Boolean(enlarged.value), set: () => (enlarged.value = '') })
watch(() => props.images, (images) => {
  for (const { id } of images) if (!(id in data)) void read(id).then(found => (data[id] = found), () => (data[id] = null))
}, { immediate: true })
</script>

<template>
  <div class="pictures">
    <template
      v-for="(picture, index) in images"
      :key="picture.id"
    >
      <button
        v-if="data[picture.id]"
        type="button"
        class="pictures__item"
        :aria-label="t('assistant.attach.enlarge', { n: index + 1 })"
        @click="enlarged = data[picture.id]!"
      >
        <img
          :src="data[picture.id]!"
          :width="picture.width"
          :height="picture.height"
          alt=""
        >
      </button>
      <span
        v-else
        class="pictures__item pictures__item--gone"
      >{{ data[picture.id] === null ? t('assistant.attach.gone') : '' }}</span>
    </template>
    <SiteDialog
      v-model="isOpen"
      :label="t('assistant.attach.enlarged')"
      max-width="1000"
    >
      <button
        type="button"
        class="pictures__large"
        data-clarity-mask="true"
        :aria-label="t('assistant.close')"
        @click="isOpen = false"
      >
        <img
          :src="enlarged"
          :alt="t('assistant.attach.enlarged')"
        >
      </button>
    </SiteDialog>
  </div>
</template>

<style scoped>
.pictures {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--s-2);
}

.pictures__item {
  display: block;
  overflow: hidden;
  width: 96px;
  height: 96px;
  border: 1px solid var(--rule);
  border-radius: var(--r-md);
  background: var(--surface-sunken);
}

.pictures__item img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.pictures__item--gone {
  display: grid;
  place-items: center;
  padding: var(--s-2);
  color: var(--text-muted);
  font-size: var(--t-xs);
  text-align: center;
}

.pictures__large img {
  display: block;
  max-width: 100%;
  max-height: 88dvh;
  height: auto;
  margin-inline: auto;
  border-radius: var(--r-md);
}
</style>
