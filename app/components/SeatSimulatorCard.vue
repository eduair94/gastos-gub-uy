<script setup lang="ts">
/**
 * La referencia a «Armá tu Parlamento», el simulador de bancas de voto-cantado.com.
 *
 * Es un proyecto ajeno: la tarjeta nombra a quien lo creó y dice que no es nuestro. El enlace es
 * una recomendación, por eso no lleva `nofollow`.
 */
const { t } = useI18n()

const HREF = 'https://voto-cantado.com/armatuparlamento/'
</script>

<template>
  <section
    class="seat"
    aria-labelledby="seat-sim-title"
  >
    <p class="u-eyebrow seat__eyebrow">
      {{ t('seatSim.eyebrow') }}
    </p>
    <h2
      id="seat-sim-title"
      class="seat__title"
    >
      {{ t('seatSim.title') }}
    </h2>
    <p class="seat__text">
      {{ t('seatSim.body') }}
    </p>
    <p class="seat__text seat__text--credit">
      {{ t('seatSim.credit') }}
    </p>
    <a
      class="seat__link"
      :href="HREF"
      target="_blank"
      rel="noopener external"
    >{{ t('seatSim.cta') }}</a>
  </section>
</template>

<style scoped>
.seat {
  display: grid;
  justify-items: start;
  gap: var(--s-3);
  padding: var(--s-5);
  border: 1px solid var(--rule);
  border-radius: var(--r-lg);
  background: var(--surface);
}

.seat__eyebrow { margin: 0; }

.seat__title {
  margin: 0;
  font-size: var(--t-md);
  line-height: 1.25;
}

.seat__text {
  margin: 0;
  max-width: 74ch;
  line-height: 1.55;
}

.seat__text--credit {
  font-size: var(--t-sm);
  color: var(--text-muted);
}

.seat__link { overflow-wrap: anywhere; }
</style>
