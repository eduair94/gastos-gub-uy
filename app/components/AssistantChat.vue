<script setup lang="ts">
import { useDisplay } from 'vuetify'
import { FAMILY_ICONS, STARTERS } from '~/utils/assistant/site'

/**
 * La conversación con el asistente. `data-clarity-mask` la deja afuera de las grabaciones de Clarity.
 *
 * El estado vive en `useAssistant`: este componente sólo lo dibuja, y
 * por eso puede cerrarse y volver a abrirse en otro lugar sin perder nada.
 */
const props = defineProps<{
  /** `panel` al costado, `full` en toda la pantalla, `page` adentro de `/asistente`. */
  variant: 'panel' | 'full' | 'page'
  canShrink?: boolean
}>()
const emit = defineEmits<{ close: [], toggle: [] }>()

const { t } = useI18n()
const { smAndDown, mdAndUp } = useDisplay()
const route = useRoute()
const localePath = useLocalePath()
const assistant = useAssistant()
const { engine, chat, turns, busy, steps, problem, draft, pictures, announcement, fresh, waiting, list } = assistant

const view = ref<'chat' | 'history'>('chat')
/** Con lugar, las conversaciones quedan a la vista al costado. Sin lugar, son otra vista. */
const wide = computed(() => props.variant !== 'panel' && mdAndUp.value)
const inHistory = computed(() => view.value === 'history' && !wide.value)
const scroller = useTemplateRef<HTMLElement>('scroller')
const box = useTemplateRef<{ focus: () => void }>('box')
const attach = useTemplateRef<{ add: (files: File[]) => void, pick: () => void }>('attach')

const connected = computed(() => Boolean(engine.id))
const ready = computed(() => Boolean(draft.value.trim() || pictures.value.length))
const engineName = computed(() => engine.id === 'puter' ? 'Puter' : engine.id ? t(`assistant.engine.${engine.id}`) : '')
/** El modelo sin el nombre de su carpeta: «openai/gpt-oss-120b». */
const shortModel = (model: string) => model.replace(/^~?.*\//, '')

/** En la ficha de algo, la primera pregunta es sobre esa ficha. */
const onRecord = computed(() => props.variant !== 'page' && Object.keys(route.params).length > 0)
const lastYear = new Date().getFullYear() - 1
const starters = computed(() => [
  ...(onRecord.value ? [['page', 'mdi-file-document-outline'] as [string, string]] : []),
  ...STARTERS,
].slice(0, wide.value ? 6 : 4).map(([key, icon]) => ({ key, icon, text: t(`assistant.start.${key}`, { year: lastYear }) })))

function focusBox() {
  // En un teléfono el teclado taparía la respuesta.
  if (!smAndDown.value) nextTick(() => box.value?.focus())
}

function toEnd(target: 'end' | 'answer') {
  nextTick(() => {
    const root = scroller.value
    if (!root) return
    const last = root.querySelector<HTMLElement>('.chat__turn:last-of-type')
    // Una respuesta larga se lee desde su pregunta, no desde la última línea.
    const top = target === 'answer' && last ? last.offsetTop - 12 : root.scrollHeight
    root.scrollTo({ top, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  })
}

watch(() => turns.value.at(-1)?.at, () => toEnd(turns.value.at(-1)?.answer ? 'answer' : 'end'))
watch(() => steps.value.length, length => length && toEnd('end'))
// Una charla nueva empieza por la bienvenida, que se lee desde arriba.
watch(() => chat.value.id, () => turns.value.length ? toEnd('end') : scroller.value?.scrollTo(0, 0))
onMounted(() => {
  void assistant.start()
  if (turns.value.length) toEnd(busy.value ? 'end' : 'answer')
  if (props.variant !== 'page') focusBox()
})
watch(connected, on => on && props.variant !== 'page' && focusBox())

async function choose(id: string) {
  view.value = 'chat'
  if (id) await assistant.openChat(id)
  else assistant.newChat()
  focusBox()
}

function stop() {
  assistant.stop()
  focusBox()
}

/** Un texto copiado de un documento trae también su imagen: ahí vale el texto. */
function onPaste(event: ClipboardEvent) {
  const files = [...(event.clipboardData?.files ?? [])]
  if (!files.length || event.clipboardData?.getData('text/plain')) return
  event.preventDefault()
  attach.value?.add(files)
}
const dropping = ref(false)
const bringsFiles = (event: DragEvent) => Boolean(event.dataTransfer?.types.includes('Files'))
function onDrag(event: DragEvent) {
  if (!bringsFiles(event)) return
  event.preventDefault()
  dropping.value = true
}
function onDrop(event: DragEvent) {
  dropping.value = false
  if (!bringsFiles(event)) return
  event.preventDefault()
  attach.value?.add([...event.dataTransfer!.files])
}
</script>

<template>
  <div
    :class="['chat', `chat--${variant}`, { 'chat--dropping': dropping }]"
    data-testid="assistant"
    data-clarity-mask="true"
    @dragover="onDrag"
    @dragleave.self="dropping = false"
    @drop="onDrop"
  >
    <aside
      v-if="wide"
      class="chat__side"
      :aria-label="t('assistant.history.title')"
    >
      <AssistantHistory @choose="choose" />
    </aside>
    <div class="chat__main">
      <header class="chat__bar">
        <v-btn
          v-if="inHistory"
          icon="mdi-arrow-left"
          variant="text"
          size="small"
          :aria-label="t('assistant.back')"
          @click="view = 'chat'"
        />
        <component
          :is="variant === 'page' ? 'h2' : 'p'"
          class="chat__title"
        >
          {{ inHistory ? t('assistant.history.title') : chat.title || t('assistant.title') }}
        </component>
        <template v-if="!wide && !inHistory">
          <v-btn
            v-if="list.length"
            icon="mdi-history"
            variant="text"
            size="small"
            :aria-label="t('assistant.history.title')"
            :title="t('assistant.history.title')"
            @click="view = 'history'"
          />
          <v-btn
            v-if="turns.length"
            icon="mdi-plus"
            variant="text"
            size="small"
            :aria-label="t('assistant.newChat')"
            :title="t('assistant.newChat')"
            @click="choose('')"
          />
        </template>
        <v-btn
          v-if="variant === 'panel' || canShrink"
          :icon="variant === 'panel' ? 'mdi-fullscreen' : 'mdi-fullscreen-exit'"
          variant="text"
          size="small"
          :aria-label="t(variant === 'panel' ? 'assistant.expand' : 'assistant.shrink')"
          :title="t(variant === 'panel' ? 'assistant.expand' : 'assistant.shrink')"
          @click="emit('toggle')"
        />
        <v-btn
          v-if="variant !== 'page'"
          icon="mdi-close"
          variant="text"
          size="small"
          :aria-label="t('assistant.close')"
          :title="t('assistant.close')"
          @click="emit('close')"
        />
      </header>

      <AssistantHistory
        v-if="inHistory"
        class="chat__scroll"
        @choose="choose"
      />
      <template v-else>
        <!-- Sólo el texto de la respuesta. Las tarjetas quedan en el orden de lectura, abajo. -->
        <div
          class="chat__announce"
          aria-live="polite"
        >
          {{ announcement }}
        </div>
        <div
          ref="scroller"
          :class="['chat__scroll', 'chat__flow', { 'chat__flow--welcome': !turns.length }]"
        >
          <div
            v-if="!turns.length"
            class="chat__welcome"
          >
            <p class="chat__hello">
              {{ t('assistant.welcome.title') }}
            </p>
            <p class="chat__lead">
              {{ t('assistant.welcome.lead') }}
            </p>
          </div>

          <div
            v-for="(turn, index) in turns"
            :key="turn.id"
            class="chat__turn"
          >
            <div class="chat__asked">
              <AssistantPictures
                v-if="turn.images"
                :images="turn.images"
              />
              <p
                v-if="turn.question"
                class="chat__question"
              >
                {{ turn.question }}
              </p>
            </div>
            <AssistantAnswer
              v-if="turn.answer"
              :answer="turn.answer"
              :saved="!fresh.has(turn.id)"
              :can-follow="index === turns.length - 1 && !busy && connected"
              @ask="assistant.send($event)"
            />
            <v-alert
              v-else-if="turn.unanswered"
              type="warning"
              variant="tonal"
              density="compact"
              data-testid="assistant-unanswered"
            >
              <p class="chat__reason">
                {{ t(`assistant.fail.${turn.unanswered}`) }}
              </p>
              <v-btn
                size="small"
                variant="outlined"
                prepend-icon="mdi-refresh"
                :disabled="busy"
                @click="assistant.send(turn.question, turn.id)"
              >
                {{ t('assistant.retry') }}
              </v-btn>
            </v-alert>
            <ul
              v-else
              class="chat__steps"
            >
              <li
                v-for="step in steps"
                :key="step.id"
                :class="['chat__step', `chat__step--${step.state}`]"
              >
                <v-progress-circular
                  v-if="step.state === 'running'"
                  indeterminate
                  size="14"
                  width="2"
                />
                <v-icon
                  v-else
                  size="15"
                >
                  {{ step.state === 'error' ? 'mdi-alert-circle-outline' : FAMILY_ICONS[step.family] }}
                </v-icon>
                <span>{{ t(`assistant.step.${step.family}`) }}<template v-if="step.detail">: «{{ step.detail }}»</template></span>
              </li>
              <li
                v-if="!steps.some(step => step.state === 'running')"
                class="chat__step chat__step--running"
              >
                <v-progress-circular
                  indeterminate
                  size="14"
                  width="2"
                />
                <span>{{ t(steps.length ? 'assistant.writing' : 'assistant.thinking') }}</span>
              </li>
            </ul>
          </div>

          <!-- Va acá y no en el pie: el pie no se desplaza, y al crecer aplastaba lo de arriba. -->
          <AssistantConnect
            v-if="!connected"
            :waiting="Boolean(waiting)"
          />
          <ul
            v-if="!turns.length"
            class="chat__starters"
          >
            <li
              v-for="starter in starters"
              :key="starter.key"
            >
              <button
                type="button"
                class="chat__starter"
                :disabled="Boolean(engine.connecting)"
                @click="assistant.send(starter.text)"
              >
                <v-icon size="18">
                  {{ starter.icon }}
                </v-icon>
                <span>{{ starter.text }}</span>
              </button>
            </li>
          </ul>
        </div>

        <footer class="chat__foot">
          <v-alert
            v-if="problem"
            type="warning"
            variant="tonal"
            density="compact"
            closable
            :close-label="t('assistant.dismiss')"
            @click:close="problem = ''"
          >
            {{ t(`assistant.fail.${problem}`) }}
          </v-alert>
          <form
            class="chat__composer u-fieldring"
            @submit.prevent="assistant.submit()"
            @paste="onPaste"
          >
            <AssistantAttach
              ref="attach"
              v-model="pictures"
            />
            <v-textarea
              ref="box"
              v-model="draft"
              class="chat__box"
              :aria-label="t('assistant.placeholder')"
              :placeholder="t('assistant.placeholder')"
              rows="1"
              max-rows="6"
              maxlength="6000"
              auto-grow
              density="compact"
              variant="plain"
              hide-details
              @keydown.enter.exact="(event: KeyboardEvent) => { if (!event.isComposing) { event.preventDefault(); assistant.submit() } }"
            />
            <div class="chat__tools">
              <v-btn
                icon="mdi-image-plus-outline"
                variant="text"
                size="small"
                :aria-label="t('assistant.attach.add')"
                :title="t('assistant.attach.add')"
                @click="attach?.pick()"
              />
              <v-menu
                v-if="connected"
                location="top start"
                max-height="360"
              >
                <template #activator="{ props: menu }">
                  <v-btn
                    v-bind="menu"
                    class="chat__engine"
                    variant="text"
                    size="small"
                    append-icon="mdi-chevron-down"
                    :disabled="busy"
                    :aria-label="t('assistant.changeModel', { model: shortModel(engine.model) })"
                  >
                    {{ shortModel(engine.model) }}
                  </v-btn>
                </template>
                <v-list
                  density="compact"
                  data-clarity-mask="true"
                >
                  <v-list-subheader>{{ engineName }}</v-list-subheader>
                  <v-list-item
                    v-for="model in engine.models"
                    :key="model"
                    :active="model === engine.model"
                    :title="shortModel(model)"
                    @click="assistant.pickModel(model)"
                  />
                  <v-divider />
                  <v-list-item
                    prepend-icon="mdi-logout"
                    :title="t('assistant.leave')"
                    :subtitle="engine.person"
                    @click="assistant.leave()"
                  />
                </v-list>
              </v-menu>
              <v-btn
                v-if="busy"
                class="chat__send"
                icon="mdi-stop"
                variant="tonal"
                size="small"
                data-testid="assistant-stop"
                :aria-label="t('assistant.stop')"
                :title="t('assistant.stop')"
                @click="stop"
              />
              <v-btn
                v-else
                type="submit"
                icon="mdi-arrow-up"
                size="small"
                class="chat__send u-cta"
                :disabled="!ready"
                :aria-label="t('assistant.send')"
                :title="t('assistant.send')"
              />
            </div>
          </form>
          <p class="chat__note">
            {{ t(connected ? 'assistant.disclaimer' : 'assistant.connect.privacy') }}
            <NuxtLink :to="localePath('/privacidad')">
              {{ t('footer.privacy') }}
            </NuxtLink>
          </p>
        </footer>
      </template>
    </div>
  </div>
</template>

<style scoped>
.chat {
  /* La columna de lectura: unas 75 letras. Con más lugar no se estira. */
  --chat-measure: 720px;
  --chat-text: var(--t-base);

  display: flex;
  height: 100%;
  min-height: 0;
  background: var(--surface);
  color: var(--text);
}

.chat--panel { --chat-text: var(--t-sm); }

.chat__side {
  flex: 0 0 272px;
  padding: var(--s-3);
  overflow-y: auto;
  overscroll-behavior: contain;
  border-right: 1px solid var(--rule);
  background: var(--bg);
}

.chat__side > * { min-height: 100%; }

.chat__main {
  position: relative;
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  container-type: inline-size;
}

.chat--dropping { box-shadow: inset 0 0 0 3px var(--focus); }

.chat__bar {
  display: flex;
  align-items: center;
  gap: var(--s-1);
  min-height: 52px;
  padding: var(--s-2) var(--s-2) var(--s-2) var(--s-4);
  border-bottom: 1px solid var(--rule);
}

.chat__title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  margin: 0;
  font-family: var(--font-body);
  font-size: var(--t-base);
  font-weight: 600;
  line-height: 1.3;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.chat__announce {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}

.chat__scroll {
  position: relative;
  flex: 1;
  min-height: 0;
  padding: var(--s-4);
  overflow-y: auto;
  overscroll-behavior: contain;
}

.chat__flow {
  display: flex;
  flex-direction: column;
  gap: var(--s-4);
}

/* Lo de adentro no se encoge: se desplaza. */
.chat__flow > * { flex-shrink: 0; }

.chat__hello {
  margin: 0 0 var(--s-1);
  font-family: var(--font-display);
  font-size: var(--t-xl);
  font-weight: 600;
  line-height: 1.2;
  text-wrap: balance;
}

.chat__lead {
  margin: 0;
  color: var(--text-muted);
  font-size: var(--chat-text);
}

.chat__starters {
  display: grid;
  gap: var(--s-2);
  margin: 0;
  padding: 0;
  list-style: none;
}

.chat__starter {
  display: flex;
  align-items: center;
  gap: var(--s-3);
  width: 100%;
  height: 100%;
  min-height: 48px;
  padding: var(--s-2) var(--s-3);
  border: 1px solid var(--rule);
  border-radius: var(--r-md);
  font-size: var(--t-sm);
  line-height: 1.4;
  text-align: start;
  transition: border-color var(--dur) var(--ease), background var(--dur) var(--ease);
}

.chat__starter:hover {
  border-color: var(--rule-strong);
  background: var(--surface-sunken);
}

.chat__starter .v-icon { color: var(--text-muted); }

.chat__turn + .chat__turn { margin-top: var(--s-4); }

.chat__asked {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: var(--s-2);
  margin-bottom: var(--s-3);
}

.chat__question {
  max-width: 88%;
  margin: 0;
  padding: var(--s-2) var(--s-3);
  border-radius: var(--r-lg) var(--r-lg) var(--r-sm) var(--r-lg);
  background: var(--celeste-wash);
  color: var(--text);
  font-size: var(--chat-text);
  line-height: 1.5;
  overflow-wrap: anywhere;
  white-space: pre-line;
}

.chat__reason { margin: 0 0 var(--s-2); }

.chat__steps {
  display: grid;
  gap: var(--s-2);
  margin: 0;
  padding: 0;
  list-style: none;
}

.chat__step {
  display: flex;
  align-items: center;
  gap: var(--s-2);
  color: var(--text-muted);
  font-size: var(--t-sm);
  overflow-wrap: anywhere;
}

.chat__step--running { color: var(--text); }

.chat__foot {
  display: grid;
  gap: var(--s-2);
  padding: var(--s-2) var(--s-3) calc(var(--s-3) + env(safe-area-inset-bottom));
}

.chat__composer {
  padding: var(--s-2);
  border: 1px solid var(--rule-strong);
  border-radius: var(--r-lg);
  background: var(--surface);
  cursor: text;
}

.chat__composer :deep(.attach) { padding: var(--s-2) var(--s-2) 0; }

/* El borde es el de la caja entera: el campo sólo pone el texto. */
.chat__box :deep(.v-field) {
  --v-field-padding-start: var(--s-2);
  --v-field-padding-end: var(--s-2);
  --v-field-padding-top: 6px;
  --v-field-padding-bottom: 6px;
  --v-input-padding-top: 0px;
}

.chat__box :deep(.v-field__input) {
  min-height: 36px;
  padding: 6px var(--s-2);
  mask-image: none;
  color: var(--text);
  font-size: var(--t-base);
}

.chat__box :deep(textarea) { resize: none; }

.chat__tools {
  display: flex;
  align-items: center;
  gap: var(--s-1);
}

.chat__engine {
  min-width: 0;
  color: var(--text-muted);
  font-weight: 500;
}

.chat__engine :deep(.v-btn__content) {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.chat__send { margin-left: auto; }

.chat__note {
  margin: 0;
  color: var(--text-muted);
  font-size: var(--t-xs);
  text-align: center;
}

.chat__note a { color: inherit; }

.chat:not(.chat--panel) .chat__scroll,
.chat:not(.chat--panel) .chat__foot { padding-inline: max(var(--s-4), calc((100% - var(--chat-measure)) / 2)); }

/* La barra de desplazamiento no corre la columna respecto de la caja de escribir. */
.chat:not(.chat--panel) .chat__scroll { scrollbar-gutter: stable both-edges; }
.chat:not(.chat--panel) .chat__flow { padding-inline: var(--s-4); }

.chat:not(.chat--panel) .chat__flow > * {
  width: 100%;
  max-width: var(--chat-measure);
  margin-inline: auto;
}

/* Con lugar, la bienvenida queda en el centro. `safe`: si no entra, empieza arriba. */
.chat--page .chat__flow--welcome { justify-content: safe center; }

@container (width >= 560px) {
  .chat__starters { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
</style>
