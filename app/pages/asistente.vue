<script setup lang="ts">
/**
 * /asistente — el asistente con IA en su propia página, con lo que puede consultar y sus límites.
 *
 * Es la misma conversación que la burbuja (`useAssistant`). El chat se arma en el navegador: la clave
 * y el historial viven ahí. Lo demás se dibuja en el servidor, para quien llega desde un buscador.
 */
const { t } = useI18n()
const localePath = useLocalePath()
const { track } = useAnalytics()
const orgLd = useOrgLd()
const mcpUrl = `${(useRuntimeConfig().public.siteUrl as string).replace(/\/$/, '')}/api/mcp`

const what = [
  ['records', 'mdi-file-document-outline'],
  ['calls', 'mdi-gavel'],
  ['analysis', 'mdi-chart-bar'],
  ['written', 'mdi-text-box-search-outline'],
] as const
const how = ['engine', 'data', 'history', 'limits'] as const

useSeo(() => ({
  title: t('assistantPage.title'),
  description: t('assistantPage.description'),
  path: '/asistente',
  type: 'website',
  kicker: t('assistantPage.eyebrow'),
  jsonLd: {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    'name': t('assistantPage.title'),
    'description': t('assistantPage.description'),
    'applicationCategory': 'ReferenceApplication',
    'operatingSystem': 'Web',
    'isAccessibleForFree': true,
    'isPartOf': orgLd,
  },
}))

onMounted(() => track('assistant_open', { source: 'page' }))
</script>

<template>
  <div class="page u-container">
    <header class="head">
      <h1>{{ t('assistantPage.title') }}</h1>
      <p class="u-lead">
        {{ t('assistantPage.lead') }}
      </p>
    </header>

    <div class="desk panel">
      <ClientOnly>
        <LazyAssistantChat variant="page" />
        <template #fallback>
          <v-skeleton-loader type="paragraph, list-item-two-line@3" />
        </template>
      </ClientOnly>
    </div>

    <section class="block">
      <h2>{{ t('assistantPage.whatTitle') }}</h2>
      <ul class="what">
        <li
          v-for="[key, icon] in what"
          :key="key"
        >
          <v-icon
            size="22"
            class="what__icon"
          >
            {{ icon }}
          </v-icon>
          {{ t(`assistantPage.what.${key}`) }}
        </li>
      </ul>
    </section>

    <section class="block">
      <h2>{{ t('assistantPage.howTitle') }}</h2>
      <div class="how">
        <p
          v-for="key in how"
          :key="key"
        >
          {{ t(`assistantPage.how.${key}`) }}
        </p>
      </div>
    </section>

    <section class="block">
      <h2>{{ t('assistantPage.mcpTitle') }}</h2>
      <p class="text">
        {{ t('assistantPage.mcpBody') }}
      </p>
      <p class="mcp">
        <code>{{ mcpUrl }}</code>
        <CopyButton
          :value="mcpUrl"
          :label="t('assistantPage.mcpLabel')"
          field="mcp_url"
        />
      </p>
      <NuxtLink :to="localePath('/developers')">
        {{ t('assistantPage.mcpMore') }}
      </NuxtLink>
    </section>
  </div>
</template>

<style scoped>
.page { padding-block: var(--s-5) var(--s-8); }
.head { margin-bottom: var(--s-4); }
.head h1 { font-size: var(--t-xl); }
.head p { margin: var(--s-1) 0 0; font-size: var(--t-base); }

.desk {
  /* El título, el chat y el lugar para escribir entran en la primera pantalla. */
  height: clamp(540px, calc(100dvh - var(--header-h) - var(--notice-h, 0px) - 188px), 860px);
  overflow: hidden;
}

.block { margin-top: var(--s-7); }
.block h2 { margin-bottom: var(--s-3); font-size: var(--t-xl); }
.text { max-width: 68ch; margin-bottom: var(--s-3); }

.what {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr));
  gap: var(--s-4) var(--s-5);
  margin: 0;
  padding: 0;
  list-style: none;
}

.what li { display: flex; gap: var(--s-3); }
.what__icon { flex: none; color: var(--celeste-deep); }

.how {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 420px), 1fr));
  gap: var(--s-4) var(--s-6);
}

.how p { margin: 0; }

.mcp {
  display: flex;
  align-items: center;
  gap: var(--s-2);
  margin-bottom: var(--s-3);
}

.mcp code {
  overflow-wrap: anywhere;
  font-family: var(--font-mono);
  font-size: var(--t-sm);
}
</style>
