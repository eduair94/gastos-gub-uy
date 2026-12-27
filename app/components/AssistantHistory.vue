<script setup lang="ts">
import type { ChatSummary } from '~/utils/assistant/chats'

/** Las conversaciones guardadas: abrir, nombrar, borrar con «Deshacer», y dónde se guardan. */
const emit = defineEmits<{ choose: [id: string] }>()

const { t } = useI18n()
const localePath = useLocalePath()
const { list, home, sync, signedIn, chat, setSync, rename, remove, clear } = useAssistant()

const editing = ref('')
const name = ref('')
const failed = ref(false)
const confirming = ref(false)

const when = (at: number) => {
  const date = new Date(at)
  const today = date.toDateString() === new Date().toDateString()
  return new Intl.DateTimeFormat(readerLocale(), today ? { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } : { day: 'numeric', month: 'short' }).format(date)
}

function edit(row: ChatSummary) {
  editing.value = row.id
  name.value = row.title
}
async function saveName() {
  const id = editing.value
  editing.value = ''
  if (id && name.value.trim()) await attempt(() => rename(id, name.value))
}
async function attempt(run: () => Promise<unknown>) {
  failed.value = false
  try {
    await run()
  }
  catch {
    failed.value = true
  }
}

/** Se va de la lista en el momento, y del todo cuando se cierra el aviso. */
const undoable = shallowRef<Awaited<ReturnType<typeof remove>>>()
const undoOpen = ref(false)
const { start: closeLater, stop: keepOpen } = useTimeoutFn(() => (undoOpen.value = false), 8000, { immediate: false })
async function drop(id: string) {
  await settle()
  await attempt(async () => {
    undoable.value = await remove(id)
    undoOpen.value = true
    closeLater()
  })
}
async function settle() {
  keepOpen()
  const last = undoable.value
  undoable.value = undefined
  undoOpen.value = false
  if (last) await attempt(last.commit)
}
async function undo() {
  keepOpen()
  const last = undoable.value
  undoable.value = undefined
  undoOpen.value = false
  if (last) await attempt(last.undo)
}
watch(undoOpen, open => !open && void settle())
onBeforeUnmount(settle)

async function clearAll() {
  confirming.value = false
  await attempt(clear)
}
</script>

<template>
  <div class="history">
    <v-btn
      class="history__new"
      variant="outlined"
      prepend-icon="mdi-plus"
      @click="emit('choose', '')"
    >
      {{ t('assistant.newChat') }}
    </v-btn>

    <ul class="history__list">
      <li
        v-for="row in list"
        :key="row.id"
        :class="['history__row', { 'history__row--on': row.id === chat.id }]"
      >
        <v-text-field
          v-if="editing === row.id"
          v-model="name"
          :label="t('assistant.history.name')"
          density="compact"
          maxlength="80"
          autofocus
          @keydown.enter.prevent="saveName"
          @keydown.esc.stop="editing = ''"
          @blur="saveName"
        />
        <template v-else>
          <button
            type="button"
            class="history__open"
            :aria-current="row.id === chat.id || undefined"
            @click="emit('choose', row.id)"
          >
            <span class="history__title">{{ row.title || t('assistant.history.untitled') }}</span>
            <span class="history__when">{{ when(row.updatedAt) }}</span>
          </button>
          <span class="history__actions">
            <v-btn
              icon="mdi-pencil"
              variant="text"
              size="x-small"
              :aria-label="t('assistant.history.rename', { title: row.title })"
              @click="edit(row)"
            />
            <v-btn
              icon="mdi-delete-outline"
              variant="text"
              size="x-small"
              :aria-label="t('assistant.history.delete', { title: row.title })"
              @click="drop(row.id)"
            />
          </span>
        </template>
      </li>
    </ul>
    <p
      v-if="!list.length"
      class="history__note"
    >
      {{ t('assistant.history.empty') }}
    </p>

    <section class="history__where">
      <v-switch
        v-if="signedIn"
        :model-value="sync"
        :label="t('assistant.history.sync')"
        color="primary"
        density="compact"
        hide-details
        @update:model-value="setSync(Boolean($event))"
      />
      <p class="history__note">
        {{ t(`assistant.history.home.${home}`) }}
        <NuxtLink
          v-if="!signedIn"
          :to="localePath('/login')"
        >
          {{ t('assistant.history.signIn') }}
        </NuxtLink>
      </p>
      <template v-if="list.length">
        <v-btn
          v-if="!confirming"
          variant="text"
          size="small"
          prepend-icon="mdi-delete-outline"
          @click="confirming = true"
        >
          {{ t('assistant.history.clear') }}
        </v-btn>
        <div
          v-else
          class="history__confirm"
          role="alert"
        >
          <p>{{ t(home === 'account' ? 'assistant.history.clearAccount' : 'assistant.history.clearHere', { n: list.length }) }}</p>
          <v-btn
            size="small"
            variant="outlined"
            @click="clearAll"
          >
            {{ t('assistant.history.clearYes') }}
          </v-btn>
          <v-btn
            size="small"
            variant="text"
            @click="confirming = false"
          >
            {{ t('assistant.history.clearNo') }}
          </v-btn>
        </div>
      </template>
    </section>

    <v-alert
      v-if="failed"
      type="warning"
      variant="tonal"
      density="compact"
    >
      {{ t('assistant.history.failed') }}
    </v-alert>
    <v-alert
      v-if="undoOpen"
      density="compact"
      variant="tonal"
      class="history__undo"
      role="status"
    >
      <span>{{ t('assistant.history.deleted') }}</span>
      <v-btn
        size="small"
        variant="text"
        @click="undo"
      >
        {{ t('assistant.history.undo') }}
      </v-btn>
    </v-alert>
  </div>
</template>

<style scoped>
.history {
  display: flex;
  flex-direction: column;
  gap: var(--s-3);
}

.history__new {
  flex: none;
  border-color: var(--rule-strong);
}

.history__list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.history__row {
  position: relative;
  display: flex;
  align-items: center;
  min-height: 44px;
  padding-inline: var(--s-2);
  border-radius: var(--r-md);
}

.history__row:hover { background: var(--surface-sunken); }
.history__row--on { background: var(--celeste-wash); }
.history__row--on .history__title { font-weight: 600; }
.history__actions { flex: none; }

/* Con mouse, las acciones ocupan el lugar de la fecha sólo en la fila señalada. */
@media (hover: hover) {
  .history__actions {
    position: absolute;
    right: var(--s-1);
    opacity: 0;
  }

  .history__row:is(:hover, :focus-within) .history__actions { opacity: 1; }
  .history__row:is(:hover, :focus-within) .history__when { visibility: hidden; }
  .history__row:is(:hover, :focus-within) .history__open { padding-right: var(--s-5); }
}

.history__open {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: space-between;
  gap: var(--s-3);
  min-width: 0;
  min-height: 44px;
  padding: var(--s-2) 0;
  text-align: start;
}

.history__title {
  overflow: hidden;
  font-size: var(--t-sm);
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.history__when {
  flex: none;
  color: var(--text-muted);
  font-size: var(--t-xs);
}

.history__note {
  margin: 0;
  color: var(--text-muted);
  font-size: var(--t-xs);
}

.history__where {
  display: grid;
  justify-items: start;
  gap: var(--s-2);
  margin-top: auto;
  padding-top: var(--s-3);
  border-top: 1px solid var(--rule);
}

.history__note a { color: var(--celeste-deep); }

.history__confirm {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s-2);
  font-size: var(--t-sm);
}

.history__confirm p {
  flex-basis: 100%;
  margin: 0;
}

.history__undo {
  position: sticky;
  bottom: 0;
  background: var(--surface);
}

.history__undo :deep(.v-alert__content) {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
</style>
