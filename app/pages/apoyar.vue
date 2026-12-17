<script setup lang="ts">
/**
 * /apoyar — por qué el sitio pide aportes, qué pagan y cómo aportar.
 *
 * Los canales salen de utils/support-channels.ts, la misma lista que usa la
 * tarjeta del corazón (DonationCard). Cada clic en un canal manda
 * `donate_click` con `provider` y `location: 'page'`, que es evento clave en GA4.
 */
const { t } = useI18n()
const localePath = useLocalePath()
const { track } = useAnalytics()
const orgLd = useOrgLd()

const costs = ['support.cost1', 'support.cost2', 'support.cost3', 'support.cost4'] as const
const orgOffers = ['support.org1', 'support.org2', 'support.org3'] as const

const sponsorHref = computed(
  () => `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(t('support.orgMailSubject'))}`,
)

useSeo(() => ({
  title: t('support.title'),
  description: t('support.lead'),
  path: '/apoyar',
  type: 'website',
  kicker: t('support.eyebrow'),
  jsonLd: [
    {
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      'name': t('support.title'),
      'description': t('support.lead'),
      'potentialAction': DONATION_CHANNELS.map(c => ({
        '@type': 'DonateAction',
        'name': c.label,
        'target': c.url,
        'recipient': { '@type': 'Organization', 'name': orgLd.name },
      })),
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

    <section
      class="give"
      :aria-label="t('support.giveTitle')"
    >
      <h2>{{ t('support.giveTitle') }}</h2>
      <p class="give__p">
        {{ t('support.giveBody') }}
      </p>
      <ul class="give__list">
        <li
          v-for="c in DONATION_CHANNELS"
          :key="c.provider"
        >
          <a
            class="give__btn"
            :href="c.url"
            target="_blank"
            rel="noopener external"
            @click="track('donate_click', { provider: c.provider, location: 'page' })"
          >
            <v-icon size="20">{{ c.icon }}</v-icon>
            <span class="give__label">{{ c.label }}</span>
            <span class="give__note">{{ t(c.noteKey) }}</span>
          </a>
        </li>
      </ul>
    </section>

    <div class="prose">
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

/* The ask sits first and on its own card: a reader who already decided to
   give should not scroll past the reasons to find the button. */
.give {
  max-width: 780px;
  padding: var(--s-5);
  border: 1px solid var(--rule);
  border-radius: var(--r-lg);
  background: var(--surface);
}

.give h2 { margin: 0 0 var(--s-2); }

.give__p {
  max-width: 68ch;
  margin: 0 0 var(--s-4);
  color: var(--text-muted);
  line-height: 1.6;
}

.give__list {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--s-3);
  margin: 0;
  padding: 0;
  list-style: none;
}

@media (min-width: 640px) {
  .give__list { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}

.give__btn {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
  column-gap: var(--s-3);
  min-height: 64px;
  padding: var(--s-3) var(--s-4);
  border-radius: var(--r-md);
  background: var(--celeste-deep);
  color: #fff;
  text-decoration: none;
  transition: background var(--dur) var(--ease);
}

.give__btn:hover { background: var(--ink); }

.give__btn:focus-visible {
  outline: 2px solid var(--focus);
  outline-offset: 2px;
}

.give__btn .v-icon { grid-row: span 2; }

.give__label {
  font-weight: 700;
  font-size: var(--t-md);
}

.give__note {
  font-size: var(--t-xs);
  opacity: 0.9;
}

.prose {
  max-width: 780px;
  margin-top: var(--s-7);
  font-size: var(--t-md);
}

.sec + .sec {
  margin-top: var(--s-6);
  padding-top: var(--s-6);
  border-top: 1px solid var(--rule);
}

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
  gap: var(--s-4);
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
