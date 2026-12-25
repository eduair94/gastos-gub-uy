<script setup lang="ts">
import type { NuxtError } from '#app'

// The site shipped without an error.vue, so a 404 or a thrown error fell through
// to Nuxt's unstyled default page. This keeps the nav, footer and voice intact.
const props = defineProps<{ error: NuxtError }>()

const { t } = useI18n()
const localePath = useLocalePath()

const is404 = computed(() => props.error?.statusCode === 404)
const feedback = useFeedbackDialog()

// Sin esto la página de error sale sin `<title>`: la pestaña muestra la URL.
useHead(() => ({
  title: titleWithBrand(is404.value ? t('errorPage.title404') : t('errorPage.titleGeneric'), t('brand.name')),
  meta: [{ name: 'robots', content: 'noindex, follow' }],
}))
const search = ref('')

// Un corte de red al abrir una ficha termina acá. La dirección es la correcta: se reintenta en el lugar.
const online = useOnline()
const reload = () => window.location.reload()
watch(online, (isOnline) => {
  if (isOnline && !is404.value) reload()
})
const lead = computed(() => {
  if (is404.value) return t('errorPage.lead404')
  return online.value ? t('errorPage.leadGeneric') : t('errorPage.leadOffline')
})

function goHome() {
  // clearError with a redirect resets Nuxt's error state as it navigates.
  clearError({ redirect: localePath('/') })
}

function submitSearch() {
  const q = search.value.trim()
  clearError({ redirect: `${localePath('/contracts')}${q ? `?search=${encodeURIComponent(q)}` : ''}` })
}
</script>

<template>
  <NuxtLayout>
    <div class="u-container err">
      <p
        v-if="online"
        class="err__code u-mono"
      >
        {{ error?.statusCode || 500 }}
      </p>
      <h1 class="err__title">
        {{ is404 ? t('errorPage.title404') : t('errorPage.titleGeneric') }}
      </h1>
      <p class="err__lead">
        {{ lead }}
      </p>

      <button
        v-if="!is404 && online"
        type="button"
        class="err__btn err__btn--solid err__retry"
        @click="reload"
      >
        {{ t('errors.generic.action') }}
      </button>

      <form
        class="err__search"
        role="search"
        @submit.prevent="submitSearch"
      >
        <input
          v-model="search"
          type="search"
          class="err__input"
          :placeholder="t('errorPage.searchPlaceholder')"
          :aria-label="t('errorPage.searchPlaceholder')"
        >
        <button
          type="submit"
          class="err__btn"
          :class="{ 'err__btn--solid': is404 }"
        >
          {{ t('errorPage.searchBtn') }}
        </button>
      </form>

      <div class="err__links">
        <button
          type="button"
          class="err__btn"
          @click="goHome"
        >
          {{ t('errorPage.home') }}
        </button>
        <NuxtLink
          :to="localePath('/contracts')"
          class="err__btn"
        >
          {{ t('errorPage.explore') }}
        </NuxtLink>
      </div>

      <!-- El formulario del buzón, con el tipo "error" ya elegido (components/FeedbackDialog.vue). -->
      <p class="err__report">
        {{ t('errorPage.reportLead') }}
        <button
          type="button"
          class="err__reportbtn"
          @click="feedback.open('bug', 'error_page')"
        >
          <v-icon
            size="16"
            aria-hidden="true"
          >
            mdi-bug-outline
          </v-icon>
          {{ t('feedback.bug') }}
        </button>
      </p>
    </div>
  </NuxtLayout>
</template>

<style scoped>
.err {
  max-width: 46rem;
  padding-block: var(--s-8) var(--s-9);
  text-align: center;
}

.err__code {
  margin: 0;
  font-size: var(--t-3xl);
  font-weight: 600;
  color: var(--celeste);
  letter-spacing: 0.04em;
}

.err__title {
  margin: var(--s-3) 0 var(--s-2);
  font-size: var(--t-2xl);
}

.err__lead {
  margin: 0 auto var(--s-6);
  max-width: 40ch;
  color: var(--text-muted);
  line-height: 1.6;
}

.err__search {
  display: flex;
  gap: var(--s-2);
  max-width: 30rem;
  margin: 0 auto var(--s-4);
}

.err__input {
  flex: 1;
  min-width: 0;
  padding: var(--s-3) var(--s-4);
  border: 1px solid var(--rule);
  border-radius: var(--r-md);
  background: var(--surface);
  color: var(--text);
  font-size: var(--t-sm);
}

.err__input:focus-visible { outline: 2px solid var(--celeste); outline-offset: 1px; }

.err__links {
  display: flex;
  gap: var(--s-2);
  justify-content: center;
  flex-wrap: wrap;
}

.err__btn {
  display: inline-flex;
  align-items: center;
  font-family: var(--font-mono);
  font-size: var(--t-xs);
  letter-spacing: 0.02em;
  padding: var(--s-3) var(--s-5);
  border-radius: var(--r-md);
  border: 1px solid var(--rule);
  background: transparent;
  color: var(--text);
  cursor: pointer;
  text-decoration: none;
  transition: border-color 0.15s ease;
}

.err__btn:hover { border-color: var(--celeste); }

.err__retry { margin-bottom: var(--s-5); }

.err__btn--solid {
  background: var(--ink);
  border-color: var(--ink);
  color: var(--paper);
}

.err__report {
  margin: var(--s-6) 0 0;
  font-size: var(--t-sm);
  color: var(--text-muted);
}

.err__reportbtn {
  display: inline-flex;
  align-items: center;
  gap: var(--s-1);
  min-height: 24px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--celeste-deep);
  font: inherit;
  text-decoration: underline;
  text-underline-offset: 3px;
  cursor: pointer;
}

.err__reportbtn:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; border-radius: var(--r-sm); }

/* The hover fill flips light in the dark theme: the label flips with it. */
.err__btn--solid:hover { background: var(--cta-fill); border-color: var(--cta-fill); color: var(--cta-fg); }

/* Letra al doble en el navegador, o un teléfono de menos de 352 px (DESIGN.md, «Large text»). */
@media (max-width: 22rem) {
  .err__search { flex-wrap: wrap; }
  .err__input { flex-basis: 100%; }
}
</style>
