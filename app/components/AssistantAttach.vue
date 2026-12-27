<script setup lang="ts">
import { newChatId, MAX_TURN_IMAGES } from '~/utils/assistant/chats'
import { type ChatPicture, IMAGE_TYPES, type PictureProblem, preparePicture } from '~/utils/assistant/images'

/** Las imágenes de la pregunta que se está escribiendo: elegir, pegar, soltar, sacar. */
const pictures = defineModel<ChatPicture[]>({ required: true })
const { t } = useI18n()
const input = useTemplateRef<HTMLInputElement>('input')
const preparing = ref(false)
const problem = ref<PictureProblem | 'many' | ''>('')

async function add(files: File[]) {
  problem.value = ''
  preparing.value = true
  for (const file of files) {
    if (pictures.value.length >= MAX_TURN_IMAGES) {
      problem.value = 'many'
      break
    }
    const picture = await preparePicture(file, newChatId())
    if (typeof picture === 'string') problem.value = picture
    else pictures.value = [...pictures.value, picture]
  }
  preparing.value = false
}

function onPick() {
  const files = [...(input.value?.files ?? [])]
  // Elegir dos veces el mismo archivo tiene que volver a avisar.
  if (input.value) input.value.value = ''
  void add(files)
}
defineExpose({ add, pick: () => input.value?.click() })
</script>

<template>
  <div :class="{ attach: pictures.length || preparing || problem }">
    <input
      ref="input"
      type="file"
      multiple
      hidden
      :accept="IMAGE_TYPES.join(',')"
      data-testid="assistant-file"
      @change="onPick"
    >
    <ul
      v-if="pictures.length || preparing"
      class="attach__list"
    >
      <li
        v-for="(picture, index) in pictures"
        :key="picture.id"
        class="attach__item"
      >
        <img
          :src="picture.data"
          :alt="t('assistant.attach.picture', { n: index + 1 })"
          width="56"
          height="56"
        >
        <button
          type="button"
          class="attach__remove"
          :aria-label="t('assistant.attach.remove', { n: index + 1 })"
          @click="pictures = pictures.filter(one => one.id !== picture.id)"
        >
          <v-icon size="14">
            mdi-close
          </v-icon>
        </button>
      </li>
      <li v-if="preparing">
        <v-progress-circular
          indeterminate
          size="20"
          width="2"
        />
      </li>
    </ul>
    <p
      v-if="problem"
      class="attach__problem"
      role="alert"
    >
      {{ t(`assistant.attach.${problem}`, { max: MAX_TURN_IMAGES }) }}
    </p>
  </div>
</template>

<style scoped>
.attach { margin-bottom: var(--s-2); }

.attach__list {
  display: flex;
  align-items: center;
  gap: var(--s-3);
  margin: 0;
  padding: 0;
  list-style: none;
}

.attach__item { position: relative; }

.attach__item img {
  display: block;
  border: 1px solid var(--rule);
  border-radius: var(--r-sm);
  object-fit: cover;
}

.attach__remove {
  position: absolute;
  top: -8px;
  right: -8px;
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  border: 1px solid var(--rule-strong);
  border-radius: var(--r-full);
  background: var(--surface);
  color: var(--text);
}

.attach__problem {
  margin: var(--s-1) 0 0;
  color: var(--alerta);
  font-size: var(--t-xs);
}
</style>
