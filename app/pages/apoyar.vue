<script setup lang="ts">
/**
 * /apoyar — por qué el sitio pide aportes, qué pagan y cómo aportar.
 *
 * El pago lo maneja DonationForm. Cada aporte que sale hacia el proveedor manda
 * `donate_click` con `location: 'page'`, que es evento clave en GA4.
 */
definePageMeta({
  // El proveedor agrega sus datos a la dirección de vuelta (`PayerID`, `payment_id`). Salen antes de que
  // cargue la página, así ninguna medición los ve.
  middleware: (to) => {
    const { aporte, cancelado } = to.query
    const extra = Object.keys(to.query).some(key => key !== 'aporte' && key !== 'cancelado')
    if (!aporte || !extra) return
    return navigateTo({ path: to.path, query: { aporte, ...(cancelado ? { cancelado } : {}) } }, { redirectCode: 302, replace: true })
  },
})

const { t } = useI18n()
const localePath = useLocalePath()
const { track } = useAnalytics()
const orgLd = useOrgLd()
const siteUrl = String(useRuntimeConfig().public.siteUrl).replace(/\/+$/, '')

const costs = ['support.cost1', 'support.cost2', 'support.cost3', 'support.cost4'] as const
const orgOffers = ['support.org1', 'support.org2', 'support.org3'] as const

const sponsorHref = computed(
  () => `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(t('support.orgMailSubject'))}`,
)

useSeo(() => ({
  title: t('support.title'),
  description: t('seo.apoyar.description'),
  path: '/apoyar',
  type: 'website',
  kicker: t('support.eyebrow'),
  jsonLd: [
    {
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      'name': t('support.title'),
      'description': t('support.lead'),
      'potentialAction': {
        '@type': 'DonateAction',
        'name': t('support.giveTitle'),
        'target': `${siteUrl}/apoyar`,
        'recipient': { '@type': 'Organization', 'name': orgLd.name },
      },
    },
    { '@context': 'https://schema.org', ...orgLd },
  ],
}))
</script>

<template>
  <div class="page u-container">
    <header class="head">
      <p class="u-eyebrow">
        {{ t('support.eyebrow') }}
      </p>
      <h1>{{ t('support.title') }}</h1>
      <p class="u-lead">
        {{ t('support.lead') }}
      </p>
    </header>

    <div class="grid">
      <section class="sec">
        <h2>{{ t('support.giveTitle') }}</h2>
        <p class="sec__lead">
          {{ t('support.giveBody') }}
        </p>
        <DonationForm />
      </section>

      <section class="sec">
        <h2>{{ t('support.costsTitle') }}</h2>
        <p>{{ t('support.costsBody') }}</p>
        <ul class="bullets">
          <li
            v-for="k in costs"
            :key="k"
          >
            {{ t(k) }}
          </li>
        </ul>
      </section>

      <section class="sec">
        <h2>{{ t('support.orgTitle') }}</h2>
        <p>{{ t('support.orgBody') }}</p>
        <ul class="bullets">
          <li
            v-for="k in orgOffers"
            :key="k"
          >
            {{ t(k) }}
          </li>
        </ul>
        <p class="links">
          <a
            :href="sponsorHref"
            @click="track('support_click', { action: 'sponsor_email' })"
          >
            <v-icon size="15">mdi-email-outline</v-icon>
            {{ t('support.orgCta') }}
          </a>
        </p>
      </section>

      <section class="sec">
        <h2>{{ t('support.freeTitle') }}</h2>
        <p>{{ t('support.freeBody') }}</p>
        <p class="links">
          <a
            :href="REPO_URL"
            target="_blank"
            rel="noopener external"
            @click="track('support_click', { action: 'github-star', location: 'page' })"
          >
            <v-icon size="15">mdi-github</v-icon>
            {{ t('donation.star') }}
          </a>
          <NuxtLink :to="localePath('/analytics/como-reportar')">
            <v-icon size="15">
              mdi-alert-circle-outline
            </v-icon>
            {{ t('support.freeReport') }}
          </NuxtLink>
          <NuxtLink :to="localePath('/investigaciones')">
            <v-icon size="15">
              mdi-arrow-right
            </v-icon>
            {{ t('support.freeShare') }}
          </NuxtLink>
        </p>
      </section>
    </div>
  </div>
</template>

<style scoped>
.page {
  padding-block: var(--s-7) var(--s-8);
}

.head {
  max-width: 62ch;
  margin-bottom: var(--s-6);
}

.head h1 { margin: var(--s-2) 0 var(--s-3); }

/* Dos mitades iguales por fila. El pedido va primero: quien ya decidió aportar no
   tiene que pasar las razones para encontrar el botón. */
.grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--s-4);
}

@media (min-width: 960px) {
  .grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}

.sec {
  padding: var(--s-5);
  border: 1px solid var(--rule);
  border-radius: var(--r-lg);
  background: var(--surface);
}

@media (max-width: 599px) {
  .sec { padding: var(--s-4); }
}

.sec .sec__lead { margin-bottom: var(--s-4); }

.sec h2 {
  max-width: 34ch;
  margin: 0 0 var(--s-3);
}

.sec p {
  max-width: 68ch;
  margin: 0;
  color: var(--text-muted);
  line-height: 1.65;
}

.bullets {
  max-width: 68ch;
  margin: var(--s-3) 0 0;
  padding-left: var(--s-5);
  color: var(--text-muted);
  line-height: 1.65;
}

.links {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s-1) var(--s-4);
  margin-top: var(--s-4) !important;
}

.links a {
  display: inline-flex;
  align-items: center;
  gap: var(--s-1);
  min-height: 40px;
  font-size: var(--t-sm);
  font-weight: 600;
  color: var(--celeste-deep);
  text-decoration: none;
}

.links a:hover { text-decoration: underline; }
</style>
