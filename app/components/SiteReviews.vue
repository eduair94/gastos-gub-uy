<script setup lang="ts">
import { trustpilotLinks, type SiteReviews } from '#shared/site-reviews'

/** Lo que la gente opina del sitio en Trustpilot, o la invitación a ser la primera. */
const { reviews } = defineProps<{ reviews: SiteReviews }>()

const { t } = useI18n()
const links = trustpilotLinks(useRuntimeConfig().public.siteUrl as string)

const lead = computed(() => {
  const { score, total, latest } = reviews
  if (!total) return t('siteReviews.none')
  return [
    t('siteReviews.count', { n: formatNumber(total) }, total),
    score && t('siteReviews.score', { score: formatDecimal(score) }),
    latest.length && t('siteReviews.latest'),
  ].filter(Boolean).join(' ')
})
</script>

<template>
  <section
    class="u-container reviews"
    aria-labelledby="opiniones"
  >
    <h2 id="opiniones">
      {{ t('siteReviews.title') }}
    </h2>
    <p class="reviews__lead">
      {{ lead }}
    </p>
    <p class="reviews__links">
      <a
        :href="links.write"
        target="_blank"
        rel="noopener"
      >{{ t('siteReviews.write') }}</a>
      <a
        v-if="reviews.total"
        :href="links.page"
        target="_blank"
        rel="noopener"
      >{{ t('siteReviews.all') }}</a>
    </p>
    <v-slide-group
      v-if="reviews.latest.length"
      class="reviews__rail"
      role="group"
      tabindex="-1"
      :aria-label="t('siteReviews.title')"
    >
      <template #prev>
        <v-btn
          icon="mdi-chevron-left"
          variant="text"
          :aria-label="t('siteReviews.prev')"
        />
      </template>
      <template #next>
        <v-btn
          icon="mdi-chevron-right"
          variant="text"
          :aria-label="t('siteReviews.next')"
        />
      </template>
      <figure
        v-for="review in reviews.latest"
        :key="review.id"
        class="review"
      >
        <!-- `VRating` deja botones y radios aunque sea `readonly`. -->
        <span
          class="review__stars"
          role="img"
          :aria-label="t('siteReviews.stars', { n: review.rating })"
        >
          <v-icon
            v-for="n in 5"
            :key="n"
            :icon="n <= review.rating ? 'mdi-star' : 'mdi-star-outline'"
            size="18"
          />
        </span>
        <blockquote
          :lang="review.language"
          class="review__text"
        >
          {{ review.text }}
        </blockquote>
        <figcaption class="review__who">
          {{ review.author || t('siteReviews.nobody') }}, <time :datetime="review.publishedAt">{{ formatDate(review.publishedAt) }}</time>
        </figcaption>
      </figure>
    </v-slide-group>
  </section>
</template>

<style scoped>
.reviews { margin-top: var(--s-8); }

.reviews__lead {
  max-width: 70ch;
  margin: var(--s-2) 0 0;
  color: var(--text-muted);
}

.reviews__links {
  display: flex;
  flex-wrap: wrap;
  gap: 0 var(--s-5);
  margin: var(--s-2) 0 var(--s-4);
}

.reviews__links a {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  color: var(--celeste-deep);
}

.review {
  display: flex;
  flex-direction: column;
  gap: var(--s-3);
  width: min(20rem, 76vw);
  margin: 0 var(--s-3) 0 0;
  padding: var(--s-5);
  background: var(--surface);
  border: 1px solid var(--rule);
  border-radius: var(--r-lg);
  white-space: normal;
}

.review__stars { color: var(--celeste-deep); }

.review__text {
  display: -webkit-box;
  margin: 0;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 7;
  overflow-wrap: anywhere;
}

.review__who {
  margin-top: auto;
  color: var(--text-muted);
  font-size: var(--t-sm);
  overflow-wrap: anywhere;
}
</style>
