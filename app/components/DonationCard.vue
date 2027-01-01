<script setup lang="ts">
// "Love" card — GitHub star + donate channels, themed with the gastos-gub design
// tokens so it adapts to light/dark. Headline action is a GitHub star (gold = the
// "sol" money accent), with the donate channels kept as the secondary row.
//
// NOT a popup: hidden by default and never auto-shown. It only appears when the
// user clicks the DonationLauncher heart next to the nav, which flips the shared
// `donation:open` state. Closing it just hides it again — no persistence, no nag.
//
// The channels come from utils/support-channels.ts, shared with /apoyar.
const { t } = useI18n()
const localePath = useLocalePath()
const { track: trackEvent } = useAnalytics()

const open = useState<boolean>('donation:open', () => false)

function close() {
  open.value = false
}

function trackStar() {
  trackEvent('support_click', { action: 'github-star', location: 'card' })
}

// Va a /apoyar, donde se elige el monto. `donate_click` cuenta recién cuando sale hacia el pago.
function goDonate() {
  trackEvent('support_click', { action: 'donate', location: 'card' })
  close()
}
</script>

<template>
  <Transition name="love">
    <div
      v-if="open"
      class="love-card love-card--open"
    >
      <div class="love-panel">
        <div class="love-panel__head">
          <span class="love-panel__title">
            <v-icon
              size="18"
              class="love-panel__heart"
            >
              mdi-heart
            </v-icon>
            {{ t('donation.support') }}
          </span>
          <button
            type="button"
            class="love-panel__x"
            :aria-label="t('donation.close')"
            @click="close"
          >
            <v-icon size="16">
              mdi-close
            </v-icon>
          </button>
        </div>

        <div class="love-panel__body">
          <p class="love-panel__msg">
            {{ t('donation.help') }}
          </p>

          <!-- Headline action: star on GitHub -->
          <a
            class="love-star"
            :href="REPO_URL"
            target="_blank"
            rel="noopener noreferrer"
            :aria-label="t('donation.star')"
            @click="trackStar"
          >
            <v-icon size="18">
              mdi-github
            </v-icon>
            <span>{{ t('donation.star') }}</span>
            <v-icon
              size="15"
              class="love-star__glint"
            >
              mdi-star
            </v-icon>
          </a>

          <div class="love-or">
            {{ t('donation.or') }}
          </div>

          <!-- Donate channels -->
          <div class="love-donate">
            <NuxtLink
              v-for="c in DONATION_CHANNELS"
              :key="c.provider"
              class="love-chip"
              :class="`love-chip--${c.provider}`"
              :to="localePath({ path: '/apoyar', query: { medio: c.provider } })"
              :aria-label="t('donation.donateWith', { name: c.label })"
              @click="goDonate"
            >
              <v-icon size="15">
                {{ c.icon }}
              </v-icon>
              {{ c.label }}
            </NuxtLink>
          </div>

          <NuxtLink
            :to="localePath('/apoyar')"
            class="love-more"
            @click="close"
          >
            {{ t('donation.more') }}
            <v-icon size="14">
              mdi-arrow-right
            </v-icon>
          </NuxtLink>
        </div>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.love-card {
  position: fixed;
  bottom: 20px;
  z-index: 1000;
}

.love-card--open {
  left: 20px;
  max-width: 288px;
}

/* Reveal/hide driven by the <Transition> around the card — it enters when the
   user clicks the nav heart and leaves when closed. */
.love-enter-active,
.love-leave-active {
  transition: opacity 0.25s var(--ease), transform 0.25s var(--ease);
}

.love-enter-from,
.love-leave-to {
  opacity: 0;
  transform: translateY(16px);
}

/* ---- Panel ---- */
.love-panel {
  border: 1px solid var(--rule);
  border-radius: var(--r-lg, 14px);
  background: var(--surface);
  box-shadow: var(--shadow-2, 0 10px 30px rgba(0, 0, 0, 0.22));
  overflow: hidden;
}

.love-panel__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s-3);
  padding: var(--s-3) var(--s-3) var(--s-2);
  border-bottom: 1px solid var(--rule);
}

.love-panel__title {
  display: inline-flex;
  align-items: center;
  gap: var(--s-2);
  font-size: var(--t-sm);
  font-weight: 700;
  color: var(--text);
}

.love-panel__heart { color: #e5484d; }

.love-panel__x {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  flex: none;
  border: 0;
  border-radius: var(--r-md);
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
  transition: color var(--dur) var(--ease), background var(--dur) var(--ease);
}

.love-panel__x:hover { color: var(--text); background: var(--surface-sunken); }

.love-panel__body {
  padding: var(--s-3);
}

.love-panel__msg {
  margin: 0 0 var(--s-3);
  font-size: var(--t-sm);
  line-height: 1.4;
  color: var(--text-muted);
}

/* GitHub star — the headline. Gold, because "gold is money" and a star is gold. */
.love-star {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: var(--s-2);
  padding: 9px var(--s-3);
  border-radius: var(--r-md);
  background: var(--sol);
  color: #1a1300;
  font-size: var(--t-sm);
  font-weight: 700;
  text-decoration: none;
  transition: filter var(--dur) var(--ease), transform var(--dur) var(--ease);
}

.love-star:hover { filter: brightness(1.05); transform: translateY(-1px); }

.love-star:focus-visible {
  outline: 2px solid var(--focus);
  outline-offset: 2px;
}

.love-star__glint { opacity: 0.85; }

.love-or {
  margin: var(--s-2) 0;
  font-size: var(--t-xs);
  text-align: center;
  color: var(--text-muted);
  text-transform: lowercase;
}

.love-donate {
  display: flex;
  gap: var(--s-2);
}

.love-chip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  flex: 1;
  padding: 7px var(--s-2);
  border-radius: var(--r-full);
  font-size: var(--t-xs);
  font-weight: 600;
  text-decoration: none;
  color: #fff;
  transition: transform var(--dur) var(--ease), filter var(--dur) var(--ease);
}

.love-chip:hover { transform: translateY(-1px); filter: brightness(1.06); }

.love-chip:focus-visible {
  outline: 2px solid var(--focus);
  outline-offset: 2px;
}

.love-chip--paypal { background: #0070ba; }
.love-chip--mercadopago { background: #0a4a8f; }

.love-more {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-top: var(--s-3);
  min-height: 32px;
  font-size: var(--t-xs);
  font-weight: 600;
  color: var(--celeste-deep);
  text-decoration: none;
}

.love-more:hover { text-decoration: underline; }

/* ---- Responsive ---- */
@media (max-width: 768px) {
  .love-card--open {
    left: 14px;
    right: 14px;
    bottom: 76px;
    max-width: none;
  }
  .love-card--min { right: 14px; }
}

@media print {
  .love-card { display: none !important; }
}
</style>
